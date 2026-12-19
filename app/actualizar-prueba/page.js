'use client'
// /actualizar-prueba — Botón "Actualizar base de datos desde producción".
// Solo existe en el ENTORNO DE PRUEBAS y solo lo ejecuta un administrador.
// Lógica: lib/sincronizacionProduccion.js · API: /api/sincronizar-produccion
// Documentación: Creditod/Ambiente de Prueba.md
import { useEffect, useState } from 'react'
import Link from 'next/link'

const ETIQUETAS = {
  cred_clientes: 'Clientes',
  cred_empresas_propias: 'Empresas propias',
  cred_tipos_prestamo: 'Tipos de préstamo',
  cred_tipos_gasto: 'Tipos de gasto',
  cred_configuracion: 'Configuración y consecutivos',
  cred_usuarios: 'Usuarios',
  cred_productos: 'Créditos',
  cred_cuotas: 'Cuotas',
  cred_pagos: 'Pagos',
  cred_movimientos_caja: 'Movimientos de caja',
  cred_historial_recalculos: 'Historial de recálculos',
  cred_unificaciones: 'Unificaciones',
  cred_gastos: 'Gastos',
  cred_retornos_empresa: 'Retornos de empresas',
  cred_auditoria: 'Auditoría',
  cred_backups: 'Historial de backups',
}

const num = n => (n === null || n === undefined ? '—' : Number(n).toLocaleString('es-CO'))
const fechaHora = iso => {
  if (!iso) return '—'
  try {
    return new Date(iso).toLocaleString('es-CO', {
      timeZone: 'America/Bogota', day: '2-digit', month: '2-digit', year: 'numeric',
      hour: '2-digit', minute: '2-digit',
    })
  } catch { return iso }
}

const MANUAL = `MANUAL — Actualizar base de datos de prueba desde producción
Inversiones Tata Liñán · Ambiente de prueba

1. ¿Para qué sirve?
   Deja la base de datos de PRUEBA exactamente igual a la de PRODUCCIÓN en ese momento,
   para probar cambios de código con los datos reales sin tocar la operación.

2. ¿Qué hace exactamente?
   a) Lee producción en modo SOLO LECTURA (no puede modificarla).
   b) Borra TODOS los datos de la base de PRUEBA.
   c) Copia las 16 tablas de producción (clientes, créditos, cuotas, pagos, caja, etc.).
   d) Verifica tabla por tabla que el contenido quedó idéntico (conteo + huella MD5).
   e) Si algo no cuadra o falla, deshace todo: la base de prueba queda como estaba antes.
   f) Conserva el usuario admin_prueba y deja encendido el "modo prueba".

3. ¿Qué se pierde?
   Todo lo que se haya hecho en el ambiente de prueba desde la última actualización
   (créditos, pagos, clientes de prueba, etc.). Producción NO se toca.

4. ¿Quién puede usarlo?
   Solo usuarios con rol ADMINISTRADOR, y solo en el ambiente de prueba.
   En producción esta pantalla y su API no existen.

5. Pasos
   1. Revise la tabla "Producción vs. Prueba".
   2. Escriba ACTUALIZAR en la casilla de confirmación.
   3. Presione "Actualizar base de datos desde producción".
   4. Espere (normalmente menos de un minuto). No cierre la página.
   5. Revise el resultado: todas las tablas deben decir "Idéntica".

6. Datos reales en prueba — precauciones
   - La base de prueba queda con cédulas, teléfonos y montos REALES: protéjala igual que producción.
   - Los consecutivos (CRED-, REC-) quedan iguales a producción: un recibo impreso desde
     prueba NO es válido.
   - Su usuario real también entra a prueba con la misma contraseña.

7. Si aparece un error
   - "Faltan las credenciales de lectura de producción": falta PROD_DB_USER / PROD_DB_PASSWORD
     en las variables de entorno del ambiente de prueba.
   - "Ya hay una actualización en curso": otra persona la está ejecutando; espere.
   - "La verificación no cuadró": no se cambió nada; intente de nuevo.
   - "Task timed out" en Vercel: la copia superó 60 s; ejecútela desde el equipo con
     node scripts/copiar_prod_a_prueba.mjs --copiar

Documentación técnica: Creditod/Ambiente de Prueba.md
`

export default function ActualizarPruebaPage() {
  const [estado, setEstado] = useState(null)
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState('')
  const [confirmacion, setConfirmacion] = useState('')
  const [ejecutando, setEjecutando] = useState(false)
  const [resultado, setResultado] = useState(null)
  const [verAyuda, setVerAyuda] = useState(false)
  const [segundos, setSegundos] = useState(0)

  const cargar = async () => {
    setCargando(true); setError('')
    try {
      const r = await fetch('/api/sincronizar-produccion', { cache: 'no-store' })
      const d = await r.json()
      if (!r.ok) throw new Error(d.error || 'No se pudo cargar el estado')
      setEstado(d)
    } catch (e) { setError(e.message) } finally { setCargando(false) }
  }

  useEffect(() => { cargar() }, [])

  useEffect(() => {
    if (!ejecutando) return
    setSegundos(0)
    const t = setInterval(() => setSegundos(s => s + 1), 1000)
    return () => clearInterval(t)
  }, [ejecutando])

  const ejecutar = async () => {
    setEjecutando(true); setError(''); setResultado(null)
    try {
      const r = await fetch('/api/sincronizar-produccion', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirmacion }),
      })
      const texto = await r.text()
      let d
      try { d = JSON.parse(texto) } catch { throw new Error(texto.slice(0, 200) || 'Respuesta inválida del servidor') }
      if (!r.ok) throw new Error(d.error || 'Error al actualizar')
      setResultado(d)
      setConfirmacion('')
      await cargar()
    } catch (e) { setError(e.message) } finally { setEjecutando(false) }
  }

  const descargarManual = () => {
    const blob = new Blob([MANUAL], { type: 'text/plain;charset=utf-8' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = 'Manual_Actualizar_BD_Prueba.txt'
    a.click()
    URL.revokeObjectURL(a.href)
  }

  const tablas = estado?.tablas || Object.keys(ETIQUETAS)
  const totalProd = estado?.filasProd ? Object.values(estado.filasProd).reduce((a, b) => a + b, 0) : null
  const totalPrueba = estado?.filasPrueba ? Object.values(estado.filasPrueba).reduce((a, b) => a + b, 0) : null
  const propias = estado?.propiasPrueba || {}
  const totalPropias = Object.values(propias).reduce((a, b) => a + (b || 0), 0)
  const puedeEjecutar = estado?.ok && !estado?.errorProd && confirmacion === 'ACTUALIZAR' && !ejecutando

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      {/* Encabezado */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">🔄 Actualizar base de datos desde producción</h1>
          <p className="text-sm text-gray-500 mt-1">
            Deja la base de <b>prueba</b> igual a la de <b>producción</b> para probar con datos reales.
          </p>
        </div>
        <div className="flex gap-2">
          <button onClick={() => setVerAyuda(v => !v)}
            className="px-3 py-2 rounded-xl border border-gray-300 bg-white text-sm font-semibold text-gray-700 hover:bg-gray-50">
            {verAyuda ? '✕ Cerrar ayuda' : '❓ ¿Cómo funciona?'}
          </button>
          <button onClick={descargarManual}
            className="px-3 py-2 rounded-xl border border-gray-300 bg-white text-sm font-semibold text-gray-700 hover:bg-gray-50">
            📄 Descargar manual
          </button>
        </div>
      </div>

      {/* Ayuda integrada */}
      {verAyuda && (
        <div className="bg-blue-50 border border-blue-200 rounded-2xl p-5 text-sm text-blue-900 space-y-2">
          <p><b>Qué hace:</b> lee producción en <b>solo lectura</b>, borra todos los datos de prueba, copia las 16 tablas y verifica tabla por tabla (conteo y huella MD5) que quedaron idénticas.</p>
          <p><b>Si algo falla:</b> se deshace todo en un solo paso — la base de prueba queda exactamente como estaba antes.</p>
          <p><b>Qué se pierde:</b> lo que se haya hecho en prueba desde la última actualización. <b>Producción nunca se modifica.</b></p>
          <p><b>Se conserva:</b> el usuario <code>admin_prueba</code> y el modo prueba encendido.</p>
          <p><b>Cuidado:</b> prueba queda con datos personales reales y con los mismos consecutivos de producción (un recibo impreso desde prueba no es válido).</p>
        </div>
      )}

      {cargando && <div className="bg-white rounded-2xl border p-6 text-gray-500">⏳ Consultando producción y prueba…</div>}

      {error && (
        <div className="bg-red-50 border border-red-300 text-red-800 rounded-2xl p-4 text-sm font-semibold">❌ {error}</div>
      )}

      {estado && !estado.ok && (
        <div className="bg-amber-50 border border-amber-300 text-amber-900 rounded-2xl p-4 text-sm">
          ⚠️ <b>No disponible:</b> {estado.motivo}
        </div>
      )}
      {estado?.errorProd && (
        <div className="bg-red-50 border border-red-300 text-red-800 rounded-2xl p-4 text-sm">
          ❌ No se pudo leer producción: {estado.errorProd}
        </div>
      )}

      {estado && (
        <>
          {/* Tarjetas de resumen */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-white rounded-2xl border p-4" title="Total de filas en las 16 tablas de la base de producción, leído en este momento en modo solo lectura.">
              <p className="text-xs font-semibold text-gray-500 uppercase">Filas en producción</p>
              <p className="text-2xl font-bold text-gray-900">{num(totalProd)}</p>
              <p className="text-xs text-gray-400">Fuente: base HERMANOS_LIÑAN (solo lectura)</p>
            </div>
            <div className="bg-white rounded-2xl border p-4" title="Total de filas en las 16 tablas de la base de prueba.">
              <p className="text-xs font-semibold text-gray-500 uppercase">Filas en prueba</p>
              <p className="text-2xl font-bold text-gray-900">{num(totalPrueba)}</p>
              {totalPropias > 0 && totalPrueba !== null && (
                <p className="text-xs text-gray-600 mt-0.5">
                  = {num(totalPrueba - totalPropias)} de producción + <b>{num(totalPropias)} propias de prueba</b>
                </p>
              )}
              <p className="text-xs text-gray-400">Fuente: base HERMANOS_LIÑAN_TEST</p>
            </div>
            <div className="bg-white rounded-2xl border p-4" title="Última vez que se ejecutó esta actualización, quién la hizo y cuánto tardó.">
              <p className="text-xs font-semibold text-gray-500 uppercase">Última actualización</p>
              <p className="text-lg font-bold text-gray-900">{estado.ultima ? fechaHora(estado.ultima.fecha) : 'Nunca desde este botón'}</p>
              {estado.ultima && (
                <p className="text-xs text-gray-400">Por {estado.ultima.usuario} · {num(estado.ultima.filas)} filas · {estado.ultima.segundos} s</p>
              )}
            </div>
          </div>

          {/* Tabla comparativa */}
          <div className="bg-white rounded-2xl border overflow-hidden">
            <div className="px-5 py-3 border-b bg-gray-50">
              <h2 className="font-bold text-gray-800">Producción vs. Prueba (antes de actualizar)</h2>
              <p className="text-xs text-gray-500">Filas por tabla. En amarillo, las tablas donde prueba ya no es igual a producción. <span className="text-indigo-700">En morado, filas que existen solo en prueba</span> (usuario <code>admin_prueba</code>, registro de la última actualización y auditoría generada en prueba): por eso prueba puede tener más filas que producción.</p>
            </div>
            <table className="w-full text-sm">
              <thead className="text-xs text-gray-500 uppercase bg-gray-50">
                <tr>
                  <th className="text-left px-5 py-2">Información</th>
                  <th className="text-right px-5 py-2">Producción</th>
                  <th className="text-right px-5 py-2">Prueba</th>
                  <th className="text-right px-5 py-2">Diferencia</th>
                </tr>
              </thead>
              <tbody>
                {tablas.map(t => {
                  const p = estado.filasProd?.[t], s = estado.filasPrueba?.[t]
                  const dif = p !== undefined && s !== undefined ? s - p : null
                  const prop = propias[t] || 0
                  // Diferencia real frente a producción, sin contar las filas propias de prueba
                  const difDatos = dif === null ? null : dif - prop
                  return (
                    <tr key={t} className={`border-t ${difDatos ? 'bg-amber-50' : ''}`}>
                      <td className="px-5 py-2">{ETIQUETAS[t] || t} <span className="text-xs text-gray-400">({t})</span></td>
                      <td className="px-5 py-2 text-right font-mono">{num(p)}</td>
                      <td className="px-5 py-2 text-right font-mono">{num(s)}</td>
                      <td className="px-5 py-2 text-right font-mono">
                        <span className={difDatos ? 'font-bold text-amber-700' : 'text-gray-400'}>
                          {difDatos === null ? '—' : difDatos === 0 ? 'igual' : (difDatos > 0 ? '+' : '') + num(difDatos)}
                        </span>
                        {prop > 0 && (
                          <span className="block text-xs text-indigo-700" title="Filas que existen solo en prueba; no vienen de producción.">
                            + {num(prop)} solo de prueba
                          </span>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            <p className="px-5 py-2 text-xs text-gray-400 border-t">
              Una tabla puede tener el mismo número de filas y aun así contenido distinto (por ejemplo, un pago editado). La verificación completa se hace al actualizar.
            </p>
          </div>

          {/* Zona de ejecución */}
          <div className="bg-white rounded-2xl border-2 border-red-200 p-5 space-y-4">
            <div>
              <h2 className="font-bold text-red-700">⚠️ Esta acción borra todos los datos de la base de PRUEBA</h2>
              <p className="text-sm text-gray-600 mt-1">
                Se reemplazan por una copia exacta de producción. Producción no se modifica. Tarda normalmente menos de un minuto.
              </p>
            </div>
            <label className="block">
              <span className="text-sm font-semibold text-gray-700">Para confirmar, escriba <b>ACTUALIZAR</b>:</span>
              <input value={confirmacion} onChange={e => setConfirmacion(e.target.value.toUpperCase())}
                disabled={ejecutando || !estado.ok}
                className="mt-1 w-full sm:w-72 border-2 border-gray-300 rounded-xl px-3 py-2 font-mono tracking-widest focus:border-red-400 focus:outline-none"
                placeholder="ACTUALIZAR" />
            </label>
            <button onClick={ejecutar} disabled={!puedeEjecutar}
              className={`w-full sm:w-auto px-6 py-3 rounded-xl font-bold text-white transition
                ${puedeEjecutar ? 'bg-red-600 hover:bg-red-700 shadow-lg' : 'bg-gray-300 cursor-not-allowed'}`}>
              {ejecutando ? `⏳ Actualizando… ${segundos} s — no cierre esta página` : '🔄 Actualizar base de datos desde producción'}
            </button>
          </div>
        </>
      )}

      {/* Resultado */}
      {resultado && (
        <div className="bg-white rounded-2xl border-2 border-green-300 overflow-hidden">
          <div className="px-5 py-4 bg-green-50 border-b border-green-200">
            <h2 className="font-bold text-green-800">✅ Base de prueba actualizada y verificada</h2>
            <p className="text-sm text-green-700">
              {num(resultado.totalFilas)} filas copiadas en {resultado.segundos} s · {fechaHora(resultado.registro?.fecha)}
            </p>
          </div>
          <table className="w-full text-sm">
            <thead className="text-xs text-gray-500 uppercase bg-gray-50">
              <tr>
                <th className="text-left px-5 py-2">Información</th>
                <th className="text-right px-5 py-2">Producción</th>
                <th className="text-right px-5 py-2">Prueba</th>
                <th className="text-center px-5 py-2">Verificación</th>
              </tr>
            </thead>
            <tbody>
              {resultado.verificacion.map(v => (
                <tr key={v.tabla} className="border-t">
                  <td className="px-5 py-2">{ETIQUETAS[v.tabla] || v.tabla}</td>
                  <td className="px-5 py-2 text-right font-mono">{num(v.filas_produccion)}</td>
                  <td className="px-5 py-2 text-right font-mono">{num(v.filas_prueba)}</td>
                  <td className="px-5 py-2 text-center">{v.identica ? <span className="text-green-700 font-semibold">✔ Idéntica</span> : <span className="text-red-700 font-semibold">✘ Diferente</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="px-5 py-3 text-xs text-gray-500 border-t">
            Después de verificar se agregaron los datos propios de prueba: el usuario <code>admin_prueba</code>, el modo prueba encendido, el registro de esta actualización y su línea de auditoría. Por eso Usuarios, Configuración y Auditoría muestran una pequeña diferencia frente a producción en la tabla de arriba — es lo esperado.
          </p>
        </div>
      )}

      <p className="text-xs text-gray-400">
        <Link href="/" className="underline">← Volver al dashboard</Link> · También se puede ejecutar desde el equipo con <code>node scripts/copiar_prod_a_prueba.mjs --copiar</code>.
      </p>
    </div>
  )
}
