// ============================================================================
// copiar_prod_a_prueba.mjs
// Copia TODOS los datos del esquema `administrativo` de PRODUCCIÓN
// (HERMANOS_LIÑAN, fecnicckenqlmpqefkth) a PRUEBA (HERMANOS_LIÑAN_TEST,
// wlmaisylyfcllkwbuasp).
//
// Uso (desde la carpeta Programa_Creditos-test):
//   node scripts/copiar_prod_a_prueba.mjs --verificar   → solo compara conteos, no escribe nada
//   node scripts/copiar_prod_a_prueba.mjs --copiar      → borra los datos de PRUEBA y copia los de producción
//
// Protecciones:
//   - Producción se lee en una transacción READ ONLY (no puede escribir aunque quisiera).
//   - Se aborta si el usuario de destino no es el del proyecto de prueba, o si origen = destino.
//   - Toda la carga en prueba va en UNA transacción: si algo falla, prueba queda como estaba.
//   - Los datos viajan como JSON generado por Postgres (row_to_json) y se insertan con
//     json_populate_recordset: sin conversiones de fechas/números en JavaScript
//     (evita el desfase UTC-5 y la pérdida de decimales).
//   - Se conserva el usuario `admin_prueba` de la base de prueba.
//   - En prueba se deja `modo_prueba = true` para que el banner de modo prueba se vea siempre
//     (los datos son iguales a producción; el banner es la señal visual de que NO es producción).
//   - Al final compara conteo y huella MD5 de cada tabla en origen y destino.
//
// Lee las credenciales de:
//   ../Programa_Creditos/.env.local      (origen: producción)
//   ./.env.local                         (destino: prueba)
// Ver Creditod/Ambiente de Prueba.md
// ============================================================================
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import pg from 'pg'

const REF_PROD   = 'fecnicckenqlmpqefkth'
const REF_PRUEBA = 'wlmaisylyfcllkwbuasp'
const S          = 'administrativo'
const LOTE       = 1000
const USUARIO_PRUEBA = 'admin_prueba'

// Orden respetando llaves foráneas (padres antes que hijos)
const TABLAS = [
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

const aqui       = path.dirname(fileURLToPath(import.meta.url))
const raizPrueba = path.resolve(aqui, '..')
const raizProd   = path.resolve(raizPrueba, '..', 'Programa_Creditos')

function leerEnv(archivo) {
  if (!fs.existsSync(archivo)) throw new Error(`No existe ${archivo}`)
  const env = {}
  for (const linea of fs.readFileSync(archivo, 'utf8').split(/\r?\n/)) {
    const m = linea.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/)
    if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, '')
  }
  for (const k of ['DB_HOST', 'DB_USER', 'DB_PASSWORD', 'DB_NAME']) {
    if (!env[k]) throw new Error(`Falta ${k} en ${archivo}`)
  }
  return env
}

function cliente(env) {
  return new pg.Client({
    host: env.DB_HOST,
    port: parseInt(env.DB_PORT || '6543'),
    database: env.DB_NAME,
    user: env.DB_USER,
    password: env.DB_PASSWORD,
    ssl: env.DB_SSL === 'false' ? false : { rejectUnauthorized: false },
    statement_timeout: 120000,
  })
}

const q = id => `"${id.replace(/"/g, '""')}"`
const pesos = n => Number(n).toLocaleString('es-CO')

async function columnasInsertables(db, tabla) {
  const r = await db.query(
    `select column_name from information_schema.columns
      where table_schema = $1 and table_name = $2 and is_generated = 'NEVER'
      order by ordinal_position`, [S, tabla])
  return r.rows.map(x => x.column_name)
}

async function resumen(db, tabla, sinUsuarioPrueba = false) {
  // Conteo + huella del contenido completo (todas las columnas, ordenado por id).
  // En prueba, cred_usuarios se compara sin admin_prueba (que no existe en producción).
  // y cred_configuracion sin la clave modo_prueba (en prueba se deja en true a propósito).
  const filtro = tabla === 'cred_configuracion' ? `where t.clave <> 'modo_prueba'`
    : sinUsuarioPrueba && tabla === 'cred_usuarios' ? `where t.usuario <> '${USUARIO_PRUEBA}'` : ''
  const r = await db.query(
    `select count(*)::int as filas,
            coalesce(md5(string_agg(t::text, '|' order by t.id)), '-') as huella
       from ${S}.${q(tabla)} t ${filtro}`)
  return r.rows[0]
}

async function main() {
  const modo = process.argv[2]
  if (!['--verificar', '--copiar'].includes(modo)) {
    console.log('Uso: node scripts/copiar_prod_a_prueba.mjs --verificar | --copiar')
    process.exit(1)
  }

  const envProd   = leerEnv(path.join(raizProd, '.env.local'))
  const envPrueba = leerEnv(path.join(raizPrueba, '.env.local'))

  // ── Protecciones de destino ───────────────────────────────
  if (!envProd.DB_USER.endsWith('.' + REF_PROD))
    throw new Error(`El origen no es producción (${envProd.DB_USER}). Abortado.`)
  if (!envPrueba.DB_USER.endsWith('.' + REF_PRUEBA))
    throw new Error(`El destino NO es la base de prueba (${envPrueba.DB_USER}). Abortado.`)
  if (envProd.DB_USER === envPrueba.DB_USER)
    throw new Error('Origen y destino son la misma base. Abortado.')

  const prod   = cliente(envProd)
  const prueba = cliente(envPrueba)
  await prod.connect()
  await prueba.connect()

  try {
    // Instantánea consistente y de solo lectura de producción
    await prod.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY')

    console.log(`\nOrigen : producción  (${REF_PROD})  — solo lectura`)
    console.log(`Destino: prueba      (${REF_PRUEBA})\n`)

    if (modo === '--verificar') {
      console.log('Tabla'.padEnd(28), 'Producción'.padStart(12), 'Prueba'.padStart(12))
      for (const t of TABLAS) {
        const a = await resumen(prod, t), b = await resumen(prueba, t, true)
        console.log(t.padEnd(28), pesos(a.filas).padStart(12), pesos(b.filas).padStart(12),
          a.huella === b.huella ? '  ✔ idéntica' : '')
      }
      await prod.query('ROLLBACK')
      return
    }

    // ── Copia ───────────────────────────────────────────────
    // Guardar el usuario de prueba para no perderlo
    const adminPrueba = (await prueba.query(
      `select row_to_json(u)::text as j from ${S}.cred_usuarios u where usuario = $1`,
      [USUARIO_PRUEBA])).rows[0]?.j

    await prueba.query('BEGIN')
    await prueba.query(`TRUNCATE ${TABLAS.map(t => `${S}.${q(t)}`).join(', ')}`)

    for (const t of TABLAS) {
      const cols = await columnasInsertables(prueba, t)
      const lista = cols.map(q).join(', ')
      let offset = 0, total = 0
      for (;;) {
        const r = await prod.query(
          `select json_agg(x)::text as j, count(*)::int as n
             from (select * from ${S}.${q(t)} order by id limit $1 offset $2) x`,
          [LOTE, offset])
        const { j, n } = r.rows[0]
        if (!n) break
        await prueba.query(
          `insert into ${S}.${q(t)} (${lista})
           select ${lista} from json_populate_recordset(null::${S}.${q(t)}, $1::json)`, [j])
        total += n; offset += LOTE
        if (n < LOTE) break
      }
      console.log(`  ${t.padEnd(28)} ${pesos(total).padStart(8)} filas`)
    }

    if (adminPrueba) {
      const r = await prueba.query(
        `insert into ${S}.cred_usuarios
         select * from json_populate_record(null::${S}.cred_usuarios, $1::json)
         on conflict do nothing`, [adminPrueba])
      console.log(`  ${USUARIO_PRUEBA} conservado: ${r.rowCount ? 'sí' : 'ya existía'}`)
    }

    // Marca visual: en prueba el banner global de "modo prueba" queda siempre encendido,
    // para distinguir a simple vista que no es producción (los datos ahora son iguales).
    await prueba.query(
      `update ${S}.cred_configuracion set valor = 'true', actualizado_en = now() where clave = 'modo_prueba'`)
    console.log('  modo_prueba = true en prueba (banner visible)')

    await prueba.query('COMMIT')

    // ── Verificación ────────────────────────────────────────
    console.log('\nVerificación (conteo y huella MD5 del contenido):')
    let ok = true
    for (const t of TABLAS) {
      const a = await resumen(prod, t), b = await resumen(prueba, t, true)
      const igual = a.huella === b.huella && a.filas === b.filas
      const nota = igual ? (t === 'cred_usuarios' ? `✔ idéntica (+ ${USUARIO_PRUEBA})` : '✔ idéntica') : '✘ DIFERENTE'
      if (!igual) ok = false
      console.log(`  ${t.padEnd(28)} prod ${pesos(a.filas).padStart(7)}  prueba ${pesos(b.filas).padStart(7)}  ${nota}`)
    }
    await prod.query('ROLLBACK')
    console.log(ok ? '\nCOPIA COMPLETA Y VERIFICADA.' : '\nATENCIÓN: hay tablas que no coinciden.')
    if (!ok) process.exitCode = 2
  } catch (e) {
    try { await prueba.query('ROLLBACK') } catch {}
    try { await prod.query('ROLLBACK') } catch {}
    console.error('\nERROR — no se cambió nada en prueba:', e.message)
    process.exitCode = 1
  } finally {
    await prod.end()
    await prueba.end()
  }
}

main().catch(e => { console.error('ERROR:', e.message); process.exit(1) })
