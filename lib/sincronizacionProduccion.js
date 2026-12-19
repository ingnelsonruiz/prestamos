// ============================================================================
// lib/sincronizacionProduccion.js
// Copia TODOS los datos del esquema `administrativo` de PRODUCCIÓN a la base de
// PRUEBA y verifica que queden idénticos. La usa el botón "Actualizar base de
// datos desde producción" (app/actualizar-prueba + app/api/sincronizar-produccion).
// Misma lógica que scripts/copiar_prod_a_prueba.mjs. Ver Creditod/Ambiente de Prueba.md
//
// Protecciones (todas obligatorias, no configurables):
//   1. Solo funciona en el ENTORNO DE PRUEBAS (NEXT_PUBLIC_ENTORNO=pruebas o Preview de Vercel).
//   2. El DESTINO (DB_USER) tiene que ser la base de prueba; si fuera producción, se aborta.
//   3. El ORIGEN (PROD_DB_USER) tiene que ser producción, y se lee en una transacción
//      READ ONLY: Postgres rechaza cualquier escritura en producción.
//   4. Borrado + carga + verificación en UNA transacción en prueba: si algo falla o la
//      verificación no cuadra, se hace ROLLBACK y la base de prueba queda como estaba.
//   5. Bloqueo (advisory lock): dos clics simultáneos no se pisan.
// ============================================================================
import { Client } from 'pg'
import { v4 as uuidv4 } from 'uuid'

export const REF_PRODUCCION = 'fecnicckenqlmpqefkth' // HERMANOS_LIÑAN
export const REF_PRUEBA     = 'wlmaisylyfcllkwbuasp' // HERMANOS_LIÑAN_TEST

const S = 'administrativo'
const LOTE = 1000
const USUARIO_PRUEBA = 'admin_prueba'
const CLAVE_ULTIMA = 'ultima_sincronizacion_produccion'
const LOCK_ID = 774411 // identificador del advisory lock de esta operación

// Orden respetando llaves foráneas (padres antes que hijos)
export const TABLAS = [
  'cred_clientes',
  'cred_empresas_propias',
  'cred_tipos_prestamo',
  'cred_tipos_gasto',
  'cred_configuracion',
  'cred_usuarios',
  'cred_productos',
  'cred_cuotas',
  'cred_pagos',
  'cred_movimientos_caja',
  'cred_historial_recalculos',
  'cred_unificaciones',
  'cred_gastos',
  'cred_retornos_empresa',
  'cred_auditoria',
  'cred_backups',
]

const q = id => `"${id.replace(/"/g, '""')}"`

export function esEntornoPruebas() {
  return process.env.NEXT_PUBLIC_ENTORNO === 'pruebas' || process.env.VERCEL_ENV === 'preview'
}

// Devuelve { ok, motivo } — si ok=false, la sincronización NO se puede ejecutar.
export function verificarConfiguracion() {
  if (!esEntornoPruebas())
    return { ok: false, motivo: 'Esta función solo existe en el entorno de pruebas.' }
  const destino = process.env.DB_USER || ''
  if (!destino.endsWith('.' + REF_PRUEBA))
    return { ok: false, motivo: 'La base conectada (DB_USER) no es la base de PRUEBA. Por seguridad no se ejecuta.' }
  const origen = process.env.PROD_DB_USER || ''
  if (!origen || !process.env.PROD_DB_PASSWORD)
    return { ok: false, motivo: 'Faltan las credenciales de lectura de producción (PROD_DB_USER y PROD_DB_PASSWORD) en las variables de entorno de prueba.' }
  if (!origen.endsWith('.' + REF_PRODUCCION))
    return { ok: false, motivo: 'PROD_DB_USER no corresponde a la base de PRODUCCIÓN.' }
  if (origen === destino)
    return { ok: false, motivo: 'Origen y destino son la misma base.' }
  return { ok: true, motivo: null }
}

function clienteProduccion() {
  return new Client({
    host: process.env.PROD_DB_HOST || process.env.DB_HOST,
    port: parseInt(process.env.PROD_DB_PORT || process.env.DB_PORT || '6543'),
    database: process.env.PROD_DB_NAME || process.env.DB_NAME,
    user: process.env.PROD_DB_USER,
    password: process.env.PROD_DB_PASSWORD,
    ssl: { rejectUnauthorized: false },
    statement_timeout: 50000,
    connectionTimeoutMillis: 10000,
  })
}

function clientePrueba() {
  return new Client({
    host: process.env.DB_HOST,
    port: parseInt(process.env.DB_PORT || '6543'),
    database: process.env.DB_NAME,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    ssl: process.env.DB_SSL === 'false' ? false : { rejectUnauthorized: false },
    statement_timeout: 50000,
    connectionTimeoutMillis: 10000,
  })
}

async function conteos(db) {
  const sql = TABLAS.map(t => `select '${t}' as tabla, count(*)::int as filas from ${S}.${q(t)}`).join(' union all ')
  const r = await db.query(sql)
  return Object.fromEntries(r.rows.map(x => [x.tabla, x.filas]))
}

async function huellas(db) {
  // Conteo + MD5 del contenido completo de cada tabla (todas las columnas, ordenado por id)
  const sql = TABLAS.map(t =>
    `select '${t}' as tabla, count(*)::int as filas,
            coalesce(md5(string_agg(x::text, '|' order by x.id)), '-') as huella
       from ${S}.${q(t)} x`).join(' union all ')
  const r = await db.query(sql)
  return Object.fromEntries(r.rows.map(x => [x.tabla, { filas: x.filas, huella: x.huella }]))
}

// Estado para la pantalla: conteos de ambas bases y última sincronización.
export async function estadoSincronizacion() {
  const conf = verificarConfiguracion()
  const prueba = clientePrueba()
  await prueba.connect()
  let ultima = null, filasPrueba = null, filasProd = null, errorProd = null
  // Filas que existen SOLO en prueba (no vienen de producción): usuario admin_prueba,
  // registro de la última actualización y la auditoría generada en prueba después de copiar.
  const propiasPrueba = {}
  try {
    filasPrueba = await conteos(prueba)
    const r = await prueba.query(`select valor from ${S}.cred_configuracion where clave = $1`, [CLAVE_ULTIMA])
    if (r.rows[0]) { try { ultima = JSON.parse(r.rows[0].valor) } catch { ultima = null } }
    const u = await prueba.query(`select count(*)::int n from ${S}.cred_usuarios where usuario = $1`, [USUARIO_PRUEBA])
    propiasPrueba.cred_usuarios = u.rows[0].n
    propiasPrueba.cred_configuracion = r.rows[0] ? 1 : 0
    if (ultima?.inicio || ultima?.fecha) {
      // fecha de auditoría se guarda en UTC (timestamp sin zona); se cuentan las líneas desde el inicio de la última copia
      const desde = ultima.inicio || new Date(new Date(ultima.fecha).getTime() - (ultima.segundos || 0) * 1000).toISOString()
      const a = await prueba.query(
        `select count(*)::int n from ${S}.cred_auditoria where fecha >= ($1::timestamptz at time zone 'UTC')`, [desde])
      propiasPrueba.cred_auditoria = a.rows[0].n
    }
  } finally { await prueba.end() }

  if (conf.ok) {
    const prod = clienteProduccion()
    try {
      await prod.connect()
      await prod.query('BEGIN TRANSACTION READ ONLY')
      filasProd = await conteos(prod)
      await prod.query('ROLLBACK')
    } catch (e) { errorProd = e.message } finally { await prod.end().catch(() => {}) }
  }
  return { ...conf, ultima, tablas: TABLAS, filasPrueba, filasProd, errorProd, propiasPrueba }
}

// Ejecuta la sincronización completa. Lanza error si algo falla (prueba queda como estaba).
export async function sincronizarDesdeProduccion({ usuario }) {
  const conf = verificarConfiguracion()
  if (!conf.ok) throw new Error(conf.motivo)

  const inicio = Date.now()
  const prod = clienteProduccion()
  const prueba = clientePrueba()
  await prod.connect()
  await prueba.connect()
  try {
    // Instantánea consistente y de SOLO LECTURA de producción
    await prod.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY')

    await prueba.query('BEGIN')
    const lock = await prueba.query('select pg_try_advisory_xact_lock($1) as ok', [LOCK_ID])
    if (!lock.rows[0].ok) {
      const e = new Error('Ya hay una actualización en curso. Espere a que termine.')
      e.status = 409
      throw e
    }

    // Conservar el usuario de prueba (no existe en producción)
    const admin = (await prueba.query(
      `select row_to_json(u)::text as j from ${S}.cred_usuarios u where usuario = $1`, [USUARIO_PRUEBA])).rows[0]?.j

    await prueba.query(`TRUNCATE ${TABLAS.map(t => `${S}.${q(t)}`).join(', ')}`)

    const copiadas = {}
    for (const t of TABLAS) {
      const cols = (await prueba.query(
        `select column_name from information_schema.columns
          where table_schema = $1 and table_name = $2 and is_generated = 'NEVER'
          order by ordinal_position`, [S, t])).rows.map(x => q(x.column_name)).join(', ')
      let offset = 0, total = 0
      for (;;) {
        // Postgres genera el JSON en producción y Postgres lo lee en prueba:
        // sin conversiones en JavaScript (no hay desfase de fechas UTC-5 ni pérdida de decimales).
        const r = await prod.query(
          `select json_agg(x)::text as j, count(*)::int as n
             from (select * from ${S}.${q(t)} order by id limit $1 offset $2) x`, [LOTE, offset])
        const { j, n } = r.rows[0]
        if (!n) break
        await prueba.query(
          `insert into ${S}.${q(t)} (${cols})
           select ${cols} from json_populate_recordset(null::${S}.${q(t)}, $1::json)`, [j])
        total += n; offset += LOTE
        if (n < LOTE) break
      }
      copiadas[t] = total
    }

    // Verificación ANTES de confirmar: contenido idéntico tabla por tabla
    const [hProd, hPrueba] = await Promise.all([huellas(prod), huellas(prueba)])
    const verificacion = TABLAS.map(t => ({
      tabla: t,
      filas_produccion: hProd[t].filas,
      filas_prueba: hPrueba[t].filas,
      identica: hProd[t].huella === hPrueba[t].huella && hProd[t].filas === hPrueba[t].filas,
    }))
    const malas = verificacion.filter(v => !v.identica)
    if (malas.length) {
      throw new Error('La verificación no cuadró en: ' + malas.map(m => m.tabla).join(', ') + '. No se cambió nada en prueba.')
    }

    // Ajustes propios del ambiente de prueba (después de verificar)
    if (admin) {
      await prueba.query(
        `insert into ${S}.cred_usuarios select * from json_populate_record(null::${S}.cred_usuarios, $1::json)
         on conflict do nothing`, [admin])
    }
    await prueba.query(
      `update ${S}.cred_configuracion set valor = 'true', actualizado_en = now() where clave = 'modo_prueba'`)
    const totalFilas = Object.values(copiadas).reduce((a, b) => a + b, 0)
    const segundos = Math.round((Date.now() - inicio) / 100) / 10
    const registro = { inicio: new Date(inicio).toISOString(), fecha: new Date().toISOString(), usuario: usuario?.nombre || 'Desconocido', filas: totalFilas, segundos }
    await prueba.query(
      `insert into ${S}.cred_configuracion (id, clave, valor, actualizado_en) values ($1, $2, $3, now())
       on conflict (clave) do update set valor = excluded.valor, actualizado_en = now()`,
      [uuidv4(), CLAVE_ULTIMA, JSON.stringify(registro)])
    await prueba.query(
      `insert into ${S}.cred_auditoria (id, usuario_id, usuario_nombre, accion, modulo, descripcion, detalle)
       values ($1, $2, $3, $4, $5, $6, $7)`,
      [uuidv4(), usuario?.id || null, usuario?.nombre || 'Desconocido',
       'Actualizar BD de prueba desde producción', 'Ambiente de prueba',
       `Copia completa de producción a prueba: ${totalFilas} filas en ${segundos} s`,
       JSON.stringify({ copiadas })])

    await prueba.query('COMMIT')
    return { ok: true, segundos, totalFilas, copiadas, verificacion, registro }
  } catch (e) {
    await prueba.query('ROLLBACK').catch(() => {})
    throw e
  } finally {
    await prod.query('ROLLBACK').catch(() => {})
    await prod.end().catch(() => {})
    await prueba.end().catch(() => {})
  }
}
