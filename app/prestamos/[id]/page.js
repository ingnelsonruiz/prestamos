'use client'
import { useEffect, useState } from 'react'
import { useParams } from 'next/navigation'
import Link from 'next/link'

const fmt = v => new Intl.NumberFormat('es-CO',{style:'currency',currency:'COP',maximumFractionDigits:0}).format(v)

const estadoColor = {
  pendiente: 'bg-gray-100 text-gray-600',
  parcial:   'bg-yellow-100 text-yellow-700',
  pagada:    'bg-green-100 text-green-700',
  mora:      'bg-red-100 text-red-700',
}

export default function DetallePrestamo() {
  const { id } = useParams()
  const [data, setData]       = useState(null)
  const [error, setError]     = useState(null)
  const [pagos, setPagos]     = useState([])
  const [editModal, setEditModal]       = useState(false)
  const [form, setForm]                 = useState({})
  const [saving, setSaving]             = useState(false)
  const [saveError, setSaveError]       = useState('')
  const [modalLiquidar, setModalLiquidar] = useState(false)
  const [liquidForm, setLiquidForm]     = useState({ monto: '', monto_interes: '', metodo: 'efectivo', notas: '', fecha: '' })
  const [liquidando, setLiquidando]     = useState(false)
  const [liquidError, setLiquidError]   = useState('')
  const [liquidOk, setLiquidOk]         = useState(null)
  const [modalConvertir, setModalConvertir] = useState(false)
  const [convertForm, setConvertForm]   = useState({ tasa: '10', periodo_tasa: 'mensual', num_cuotas: '4', frecuencia_cobro: 'mensual', fecha_primer_pago: '', metodo_calculo: 'plano' })
  const [convirtiendo, setConvirtiendo] = useState(false)
  const [convertError, setConvertError] = useState('')

  const cargar = () => {
    fetch(`/api/productos/${id}`)
      .then(r => r.json())
      .then(d => {
        if (d.error) { setError(d.error); return }
        setData(d)
        // Cargar historial de pagos
        fetch(`/api/pagos?producto_id=${id}`)
          .then(r => r.json())
          .then(setPagos)
        setForm({
          monto_capital:        d.monto_capital,
          tasa_interes:         d.tasa_interes,
          periodo_tasa:         d.periodo_tasa,
          frecuencia_cobro:     d.frecuencia_cobro,
          num_cuotas:           d.num_cuotas,
          fecha_primer_pago:    d.fecha_primer_pago?.split('T')[0],
          metodo_calculo:       d.metodo_calculo,
          cuota_inicial:        d.cuota_inicial || 0,
          descripcion_bien:     d.descripcion_bien || '',
          valor_comercial_bien: d.valor_comercial_bien || '',
          fecha_limite_rescate: d.fecha_limite_rescate?.split('T')[0] || '',
          notas:                d.notas || '',
        })
      })
  }

  useEffect(() => { cargar() }, [id])

  const guardarEdicion = async () => {
    setSaving(true); setSaveError('')
    const res = await fetch(`/api/productos/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...form, _recalcular: true,
        monto_capital: parseFloat(form.monto_capital),
        tasa_interes:  parseFloat(form.tasa_interes),
        num_cuotas:    parseInt(form.num_cuotas),
        cuota_inicial: parseFloat(form.cuota_inicial||0),
      })
    })
    const result = await res.json()
    setSaving(false)
    if (!res.ok) { setSaveError(result.error); return }
    setEditModal(false)
    cargar()
  }

  const eliminar = async () => {
    if (!confirm('¿Eliminar este préstamo? Esta acción no se puede deshacer.')) return
    const res = await fetch(`/api/productos/${id}`, { method: 'DELETE' })
    const result = await res.json()
    if (!res.ok) { alert(result.error); return }
    window.location.href = '/prestamos'
  }

  const set = (k,v) => setForm(f => ({...f,[k]:v}))
  const setC = (k,v) => setConvertForm(f => ({...f,[k]:v}))

  const confirmarConversion = async () => {
    if (!convertForm.fecha_primer_pago) { setConvertError('Selecciona la fecha del primer pago'); return }
    setConvirtiendo(true); setConvertError('')
    // Usa el flujo de refinanciación: crea un préstamo nuevo con el saldo pendiente
    const res = await fetch('/api/productos', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        cliente_id:         data.cliente_id,
        tipo:               'prestamo',
        monto_capital:      saldoPendiente,
        tasa_interes:       parseFloat(convertForm.tasa),
        periodo_tasa:       convertForm.periodo_tasa,
        frecuencia_cobro:   convertForm.frecuencia_cobro,
        num_cuotas:         parseInt(convertForm.num_cuotas),
        fecha_primer_pago:  convertForm.fecha_primer_pago,
        con_interes:        true,
        metodo_calculo:     convertForm.metodo_calculo,
        cuota_inicial:      0,
        notas:              `Conversión desde ${data.tipo} — saldo inicial $${saldoPendiente.toLocaleString('es-CO')}`,
        es_refinanciacion_de: id,
      })
    })
    const result = await res.json()
    setConvirtiendo(false)
    if (!res.ok) { setConvertError(result.error); return }
    setModalConvertir(false)
    // Navegar al nuevo préstamo
    window.location.href = `/prestamos/${result.producto.id}`
  }

  const confirmarLiquidacion = async () => {
    const monto = parseFloat(liquidForm.monto)
    if (!monto || monto <= 0) { setLiquidError('Ingresa el valor acordado'); return }
    if (monto < saldoCapitalPendiente) {
      setLiquidError(`El valor acordado no puede ser menor al saldo de capital (${fmt(saldoCapitalPendiente)}). Puedes perdonar intereses, pero no el capital prestado.`)
      return
    }
    setLiquidando(true); setLiquidError('')
    const hoy = new Date()
    const fechaDefault = `${hoy.getFullYear()}-${String(hoy.getMonth()+1).padStart(2,'0')}-${String(hoy.getDate()).padStart(2,'0')}`
    const res = await fetch(`/api/productos/${id}/liquidar`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        monto_acordado: monto,
        monto_interes:  parseFloat(liquidForm.monto_interes || 0) || 0,
        metodo_pago:    liquidForm.metodo,
        notas:          liquidForm.notas,
        fecha_pago:     liquidForm.fecha || fechaDefault,
      })
    })
    const data = await res.json()
    setLiquidando(false)
    if (!res.ok) { setLiquidError(data.error); return }
    setLiquidOk(data)
    setModalLiquidar(false)
    cargar()
  }

  if (error) return <div className="text-red-600 p-4 bg-red-50 rounded-lg">❌ {error}</div>
  if (!data)  return <div className="text-gray-400 p-4">Cargando...</div>

  const totalPagado          = data.cuotas?.reduce((s,c) => s + parseFloat(c.monto_pagado||0), 0) || 0
  // Pendiente por cuota nunca negativo: una cuota sobrepagada (monto_pagado >
  // monto_cuota, por excedente abonado a capital) no debe restar del total.
  const totalPendiente       = data.cuotas?.reduce((s,c) => s + Math.max(0, parseFloat(c.monto_cuota) - parseFloat(c.monto_pagado||0)), 0) || 0
  const totalProyectado      = data.cuotas?.reduce((s,c) => s + parseFloat(c.monto_cuota), 0) || 0
  const totalIntereses       = data.cuotas?.reduce((s,c) => s + parseFloat(c.abono_interes||0), 0) || 0
  const cuotasPagadas        = data.cuotas?.filter(c => c.estado === 'pagada').length || 0
  const cuotasParciales      = data.cuotas?.filter(c => c.estado === 'parcial').length || 0
  const cuotasPendientesLimpias = data.cuotas?.filter(c => c.estado === 'pendiente').length || 0
  const cuotasMora           = data.cuotas?.filter(c => {
    const vence = c.fecha_vencimiento?.split('T')[0]
    const hoyStr = new Date().toISOString().split('T')[0]
    return vence < hoyStr && c.estado !== 'pagada'
  }).length || 0
  // Saldo SOLO de capital pendiente (sin intereses futuros) — referencia para liquidar.
  // Convención del sistema: el pago cubre PRIMERO el interés del período y el resto
  // baja capital. Por tanto, capital pendiente de una cuota = abono_capital −
  // (lo ya pagado por encima del interés). NO se prorratea: si el interés ya se
  // cobró, todo lo que falta es capital puro.
  const saldoCapitalPendiente = data.cuotas?.filter(c => c.estado !== 'pagada')
    .reduce((s,c) => {
      const montoPagado  = parseFloat(c.monto_pagado || 0)
      const abonoCapital = parseFloat(c.abono_capital || 0)
      const abonoInteres = parseFloat(c.abono_interes || 0)
      const capitalPagado = Math.max(0, montoPagado - abonoInteres)  // interés primero
      return s + Math.max(0, abonoCapital - capitalPagado)
    }, 0) || 0
  const puedeEditar     = !data.tiene_pagos

  // ── "Debía antes del pago" (por cuota) ─────────────────────────────────
  // Lo que el cliente debía justo antes del PRIMER pago aplicado a cada cuota:
  //   capital pendiente en ese momento + interés del período de esa cuota.
  // Se calcula SOLO con cred_pagos.monto_capital / monto_interes (inmutables,
  // guardados al momento del cobro) — NUNCA con cred_cuotas.abono_capital /
  // abono_interes, que recalcularCuotasPlano() reescribe después de cada pago
  // (regla crítica 13 de Creditod/CLAUDE.md).
  //   capital antes = monto_capital del crédito − Σ monto_capital de los pagos
  //                   registrados ANTES de ese pago (orden: fecha_pago, recibo)
  //   interés       = Σ monto_interes de los pagos de esa cuota
  const saldoAntesPorCuota = (() => {
    const ordenados = [...pagos].sort((a, b) =>
      String(a.fecha_pago).localeCompare(String(b.fecha_pago)) ||
      String(a.numero_recibo || '').localeCompare(String(b.numero_recibo || '')))
    const capitalInicial = parseFloat(data.monto_capital || 0)
    let capitalPagadoAcum = 0
    const mapa = {}
    for (const pg of ordenados) {
      const capitalPago = parseFloat(pg.monto_capital || 0)
      const interesPago = parseFloat(pg.monto_interes || 0)
      if (!mapa[pg.cuota_id]) {
        mapa[pg.cuota_id] = {
          capitalAntes: Math.max(0, capitalInicial - capitalPagadoAcum),
          interes: 0,
          recibo: pg.numero_recibo,
          fecha: pg.fecha_pago,
          numPagos: 0,
        }
      }
      mapa[pg.cuota_id].interes += interesPago
      mapa[pg.cuota_id].numPagos += 1
      mapa[pg.cuota_id].pagado = (mapa[pg.cuota_id].pagado || 0) + parseFloat(pg.monto || 0)
      capitalPagadoAcum += capitalPago
      // "Quedó debiendo": capital pendiente después del ÚLTIMO pago de esta cuota.
      // El interés del período ya quedó cubierto por ese pago, así que es solo capital.
      mapa[pg.cuota_id].capitalDespues = Math.max(0, capitalInicial - capitalPagadoAcum)
      mapa[pg.cuota_id].reciboFinal = pg.numero_recibo
    }
    for (const k of Object.keys(mapa)) mapa[k].total = mapa[k].capitalAntes + mapa[k].interes
    return mapa
  })()

  // Fecha real de entrega del dinero (editable al crear el crédito, ver
  // 22_fecha_desembolso.sql). Créditos anteriores a esa migración no la
  // tienen — se usa fecha_creacion::date como respaldo. Se arma con
  // 'T12:00:00' para evitar el desfase de un día por UTC (convención del
  // sistema, ver CLAUDE.md §10).
  const fechaDesembolsoStr = data.fecha_desembolso
    ? String(data.fecha_desembolso).split('T')[0]
    : (data.fecha_creacion ? String(data.fecha_creacion).split('T')[0] : null)
  const fechaDesembolsoObj = fechaDesembolsoStr ? new Date(fechaDesembolsoStr + 'T12:00:00') : null

  // ── Score de comportamiento de pago ───────────────────────────────────────
  // Evaluar TODAS las cuotas con actividad (pagadas o parciales), independiente de fecha
  const calcularScore = () => {
    const cuotas = data.cuotas || []
    const hoyStr = new Date().toISOString().split('T')[0]
    // Solo evaluar cuotas con actividad real (pagos hechos o vencidas)
    const evaluables = cuotas.filter(c =>
      c.fecha_vencimiento !== '2099-12-31' && (
        c.estado === 'pagada' ||
        c.estado === 'parcial' ||
        c.fecha_vencimiento?.split('T')[0] <= hoyStr
      )
    )
    // Sin historial real: ninguna cuota pagada ni vencida aún
    const hayPagos = cuotas.some(c => parseFloat(c.monto_pagado||0) > 0)
    if (evaluables.length === 0 || !hayPagos) return null // null = sin historial

    const pagadas   = evaluables.filter(c => c.estado === 'pagada').length
    const parciales = evaluables.filter(c => c.estado === 'parcial').length
    const enMora    = evaluables.filter(c =>
      c.estado !== 'pagada' && c.estado !== 'parcial' &&
      parseFloat(c.monto_cuota) - parseFloat(c.monto_pagado||0) > 0
    ).length

    let score = ((pagadas * 1.0) + (parciales * 0.5) + (enMora * 0)) / evaluables.length * 100
    if (data.estado === 'refinanciado') score = Math.max(0, score - 20) // penalización por refinanciación
    return Math.round(Math.max(0, Math.min(100, score)))
  }

  const score = calcularScore()
  const nivel = score >= 86 ? 'diamante'
              : score >= 66 ? 'oro'
              : score >= 41 ? 'plata'
              : 'bronce'

  const nivelConfig = {
    bronce:   { label: 'Bronce',   emoji: '🥉', color: 'from-orange-700 to-orange-500', bg: 'bg-orange-50',   text: 'text-orange-700',   border: 'border-orange-200', desc: 'Pagador con dificultades — seguimiento frecuente necesario.' },
    plata:    { label: 'Plata',    emoji: '🥈', color: 'from-gray-400 to-gray-300',     bg: 'bg-gray-50',     text: 'text-gray-600',     border: 'border-gray-200',   desc: 'Pagador regular — cumple pero con algunos retrasos.' },
    oro:      { label: 'Oro',      emoji: '🥇', color: 'from-yellow-500 to-yellow-300', bg: 'bg-yellow-50',   text: 'text-yellow-700',   border: 'border-yellow-200', desc: 'Buen pagador — cumple la mayoría de cuotas a tiempo.' },
    diamante: { label: 'Diamante', emoji: '💎', color: 'from-cyan-500 to-blue-400',     bg: 'bg-cyan-50',     text: 'text-cyan-700',     border: 'border-cyan-200',   desc: 'Pagador excelente — historial impecable, cliente prioritario.' },
  }
  const cfg = nivelConfig[nivel]

  // Refinanciación: hay saldo pendiente y el préstamo no está saldado
  const saldoPendiente = Math.round(totalPendiente)
  const puedeRefinanciar = saldoPendiente > 0 && !['saldado','refinanciado'].includes(data.estado)

  const urlRefinanciar = `/prestamos/nuevo?cliente=${data.cliente_id}&capital=${saldoPendiente}&refinancia=${id}`
  const urlCongelar    = `/prestamos/nuevo?cliente=${data.cliente_id}&capital=${saldoPendiente}&refinancia=${id}&congelar=1`

  // Refinanciar SOLO el capital pendiente de un crédito con interés congelado
  // (interes_fijo=true): el interés se recalcula sobre el capital nuevo (más
  // bajo) en vez del capital original, manteniendo el mismo congelamiento.
  // Tasa/periodo/frecuencia/método viajan en la URL para prellenar y bloquear
  // esas condiciones en /prestamos/nuevo — solo el número de cuotas es libre.
  const cuotasPorCerrar = data.cuotas?.filter(c => c.estado !== 'pagada').length || 0
  const puedeRefinanciarCapitalFijo = data.interes_fijo && saldoCapitalPendiente > 0.5
    && !['saldado','refinanciado'].includes(data.estado)
  const urlRefinanciarCapitalFijo =
    `/prestamos/nuevo?cliente=${data.cliente_id}&capital=${Math.round(saldoCapitalPendiente)}` +
    `&refinancia=${id}&fijo=1&tasa=${data.tasa_interes}&periodo=${data.periodo_tasa}` +
    `&frecuencia=${data.frecuencia_cobro}&metodo=${data.metodo_calculo}&cuotas=${cuotasPorCerrar}`
  // Misma refinanciación de capital congelado, pero permitiendo sumar dinero
  // nuevo (inyección) al saldo — un solo crédito nuevo por el total.
  const urlRefinanciarMasInyeccion = `${urlRefinanciarCapitalFijo}&inyeccion=1`

  // Refinanciar + prestar más para créditos SIN interés congelado: la base
  // que se rueda al nuevo crédito es SOLO el capital pendiente
  // (saldoCapitalPendiente), no el saldo total con interés (saldoPendiente).
  // Igual que en la variante de capital congelado — el interés de las cuotas
  // que aún no vencen no está "causado" todavía, así que no debe
  // recapitalizarse junto con el dinero nuevo (evita cobrar interés sobre
  // interés no devengado). Solo se define tasa/periodo/frecuencia/método
  // libremente, a diferencia de la variante congelada que los bloquea.
  const puedeInyectarNormal = !data.interes_fijo && saldoCapitalPendiente > 0.5
    && !['saldado','refinanciado'].includes(data.estado)
  const urlRefinanciarNormalMasInyeccion =
    `/prestamos/nuevo?cliente=${data.cliente_id}&capital=${Math.round(saldoCapitalPendiente)}` +
    `&refinancia=${id}&inyeccion=1`

  return (
    <div className="space-y-6 max-w-5xl">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 text-sm text-gray-500">
          <Link href="/prestamos" className="hover:text-gray-700">← Préstamos</Link>
          <span>/</span>
          <span className="text-gray-700 font-medium">{data.nombre_cliente || data.nombre_empresa || '—'}</span>
        </div>
        <div className="flex gap-2">
          {puedeEditar && (
            <>
              <button onClick={() => setEditModal(true)}
                className="bg-yellow-500 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-yellow-600">
                ✏️ Editar
              </button>
              <button onClick={eliminar}
                className="bg-red-500 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-red-600">
                🗑 Eliminar
              </button>
            </>
          )}
          {puedeRefinanciar && (
            <>
              {/* Convertir a préstamo — solo para cuentas abiertas (fiado, adelanto, migrados) */}
              {['fiado','adelanto'].includes(data.tipo) && (
                <button
                  onClick={() => { setConvertError(''); setModalConvertir(true) }}
                  className="bg-teal-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-teal-700">
                  🔀 Convertir a préstamo
                </button>
              )}
              <button
                onClick={() => { setLiquidForm({ monto: String(Math.round(saldoPendiente)), monto_interes: '', metodo: 'efectivo', notas: '', fecha: '' }); setLiquidError(''); setModalLiquidar(true) }}
                className="bg-emerald-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-emerald-700">
                💵 Liquidar crédito
              </button>
              <Link href={urlRefinanciar}
                className="bg-purple-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-purple-700">
                🔄 Refinanciar saldo ({fmt(saldoPendiente)})
              </Link>
              {/* Congelar: difiere el saldo total en cuotas SIN interés adicional */}
              <Link href={urlCongelar}
                title="Difiere la deuda total en cuotas sin cobrar más interés"
                className="bg-cyan-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-cyan-700">
                ❄️ Congelar ({fmt(saldoPendiente)})
              </Link>
            </>
          )}
        </div>
      </div>

      {!puedeEditar && data.estado !== 'refinanciado' && (
        <div className="bg-amber-50 border border-amber-200 rounded-lg px-4 py-2.5 text-sm text-amber-700">
          ⚠️ Este préstamo ya tiene pagos registrados — no puede editarse.
        </div>
      )}

      {/* Aviso: este crédito fue refinanciado */}
      {data.estado === 'refinanciado' && data.refinanciado_por && (
        <div className="bg-purple-50 border border-purple-300 rounded-lg px-4 py-3 text-sm text-purple-800 flex justify-between items-center">
          <span>🔄 Este crédito fue <strong>refinanciado</strong>. El saldo pendiente pasó a un nuevo crédito.</span>
          <Link href={`/prestamos/${data.refinanciado_por}`}
            className="ml-4 bg-purple-600 text-white px-3 py-1.5 rounded-lg text-xs font-medium hover:bg-purple-700 whitespace-nowrap">
            Ver nuevo crédito →
          </Link>
        </div>
      )}

      {/* Aviso: este crédito es una refinanciación */}
      {data.es_refinanciacion_de && (
        <div className="bg-blue-50 border border-blue-200 rounded-lg px-4 py-3 text-sm text-blue-800 flex justify-between items-center">
          <span>🔗 Este crédito es una <strong>refinanciación</strong> de un crédito anterior.</span>
          <Link href={`/prestamos/${data.es_refinanciacion_de}`}
            className="ml-4 bg-blue-600 text-white px-3 py-1.5 rounded-lg text-xs font-medium hover:bg-blue-700 whitespace-nowrap">
            Ver crédito original →
          </Link>
        </div>
      )}

      {/* Aviso: este crédito tiene el interés congelado (fijo sobre capital original) */}
      {data.interes_fijo && (
        <div className="bg-cyan-50 border border-cyan-300 rounded-lg px-4 py-3 text-sm text-cyan-800 flex items-center gap-2">
          <span className="text-lg">❄️</span>
          <span>
            Este crédito tiene el <strong>interés congelado</strong>: cada cuota cobra interés fijo sobre el capital
            original ({fmt(data.monto_capital)}). Aunque el cliente abone a capital, el interés de las cuotas
            siguientes <strong>no baja</strong> — a diferencia del resto de los créditos, donde abonar capital sí
            reduce el interés recalculado.
          </span>
        </div>
      )}

      {/* Encabezado */}
      <div className="bg-white rounded-xl border p-6">

        {/* ── NÚMERO DE CRÉDITO PROMINENTE ── */}
        {data.referencia && (
          <div className="mb-5 flex items-center gap-4 p-4 rounded-2xl"
            style={{
              background: 'linear-gradient(135deg, #0d1f3c 0%, #1e3a5f 50%, #1e40af 100%)',
              boxShadow: '0 4px 24px rgba(13,31,60,0.25)',
            }}>
            {/* Ícono hash */}
            <div className="shrink-0 w-12 h-12 rounded-xl flex items-center justify-center text-white font-black text-xl"
              style={{ background: 'rgba(255,255,255,0.15)', border: '1px solid rgba(255,255,255,0.2)' }}>
              #
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-[10px] font-black uppercase tracking-[0.25em] text-blue-300 mb-0.5">
                Número de Crédito
              </p>
              <p className="text-2xl md:text-3xl font-black text-white tracking-widest font-mono leading-none">
                {data.referencia}
              </p>
            </div>
            {/* Badge tipo */}
            <div className="shrink-0">
              <span className="px-3 py-1.5 rounded-lg text-xs font-black uppercase tracking-widest"
                style={{ background: 'rgba(234,179,8,0.2)', border: '1px solid rgba(234,179,8,0.4)', color: '#fde68a' }}>
                {data.tipo}
              </span>
            </div>
          </div>
        )}

        <div className="flex justify-between items-start flex-wrap gap-4">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              {!data.referencia && (
                <span className="text-xs uppercase font-bold text-primary-600 bg-primary-50 px-2 py-1 rounded">
                  {data.tipo}
                </span>
              )}
            </div>
            <h2 className="text-xl font-bold mt-0">{data.nombre_cliente}</h2>
            <p className="text-gray-500 text-sm">{data.documento}</p>
          </div>
          {/* Datos clave del préstamo en el encabezado */}
          <div className="flex flex-wrap gap-3 text-sm">
            <div className="bg-gray-50 border border-gray-200 rounded-xl px-4 py-2 text-center">
              <p className="text-xs text-gray-400">📅 Fecha de desembolso</p>
              <p className="font-bold text-gray-800 mt-0.5">
                {fechaDesembolsoObj ? fechaDesembolsoObj.toLocaleDateString('es-CO', {day:'2-digit', month:'short', year:'numeric'}) : '—'}
              </p>
            </div>
            {data.metodo_desembolso && (
              <div className="bg-gray-50 border border-gray-200 rounded-xl px-4 py-2 text-center">
                <p className="text-xs text-gray-400">💸 Desembolso</p>
                <p className="font-bold text-gray-800 mt-0.5">
                  {({efectivo:'💵 Efectivo',transferencia:'🏦 Transferencia',nequi:'📱 Nequi',daviplata:'📱 Daviplata',llave_breb:'🔑 Llave Bre-B',otro:'Otro'})[data.metodo_desembolso] || data.metodo_desembolso}
                </p>
                {(data.entidad_desembolso || data.referencia_desembolso) && (
                  <p className="text-[11px] text-gray-500 mt-0.5">
                    {[data.entidad_desembolso, data.referencia_desembolso].filter(Boolean).join(' · ')}
                  </p>
                )}
              </div>
            )}
            {data.tipo !== 'fiado' && data.tipo !== 'adelanto' && (
              <>
                <div className="bg-gray-50 border border-gray-200 rounded-xl px-4 py-2 text-center">
                  <p className="text-xs text-gray-400">Tasa</p>
                  <p className="font-bold text-gray-800 mt-0.5">{data.tasa_interes}% {data.periodo_tasa}</p>
                  {data.interes_fijo && (
                    <span className="inline-block mt-1 text-[10px] font-bold bg-cyan-100 text-cyan-700 px-1.5 py-0.5 rounded-full"
                      title="Interés fijo: no baja aunque se abone a capital">
                      ❄️ Fijo
                    </span>
                  )}
                </div>
                <div className="bg-gray-50 border border-gray-200 rounded-xl px-4 py-2 text-center">
                  <p className="text-xs text-gray-400">Cuotas</p>
                  <p className="font-bold text-gray-800 mt-0.5">{data.num_cuotas} {data.frecuencia_cobro}</p>
                </div>
              </>
            )}
          </div>
          <span className={`px-3 py-1 rounded-full text-sm font-medium
            ${data.estado==='saldado'      ? 'bg-green-100 text-green-700' :
              data.estado==='en_mora'      ? 'bg-red-100 text-red-700' :
              data.estado==='refinanciado' ? 'bg-purple-100 text-purple-700' :
              'bg-blue-100 text-blue-700'}`}>
            {data.estado}
          </span>
        </div>

        {/* KPIs fila 1: financieros */}
        <div className="grid grid-cols-2 md:grid-cols-3 gap-3 mt-6">
          <div className="bg-gray-50 rounded-lg p-3 text-center">
            <p className="text-xs text-gray-500">Capital desembolsado</p>
            <p className="font-bold text-gray-800">{fmt(data.monto_capital)}</p>
          </div>
          <div className="bg-orange-50 rounded-lg p-3 text-center">
            <p className="text-xs text-gray-500">Intereses totales</p>
            <p className="font-bold text-orange-600">{fmt(totalIntereses)}</p>
          </div>
          <div className="bg-indigo-50 rounded-lg p-3 text-center border border-indigo-100">
            <p className="text-xs text-indigo-500 font-semibold">📊 Total proyectado</p>
            <p className="font-bold text-indigo-700 text-lg">{fmt(totalProyectado)}</p>
            <p className="text-xs text-indigo-400">(capital + intereses)</p>
          </div>
        </div>

        {/* KPIs fila 2: estado actual */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mt-3">
          <div className="bg-green-50 rounded-lg p-3 text-center">
            <p className="text-xs text-gray-500">Cobrado hasta hoy</p>
            <p className="font-bold text-green-700">{fmt(totalPagado)}</p>
          </div>
          <div className="bg-blue-50 rounded-lg p-3 text-center">
            <p className="text-xs text-gray-500">Saldo total pendiente</p>
            <p className="font-bold text-blue-700">{fmt(totalPendiente)}</p>
            <p className="text-xs text-blue-400">(capital + interés)</p>
          </div>
          <div className="bg-amber-50 rounded-lg p-3 text-center border border-amber-200">
            <p className="text-xs text-amber-600 font-semibold">💰 Saldo solo capital</p>
            <p className="font-bold text-amber-700">{fmt(saldoCapitalPendiente)}</p>
            <p className="text-xs text-amber-500">referencia liquidación</p>
          </div>
          <div className="bg-gray-50 rounded-lg p-3 text-center">
            <p className="text-xs text-gray-500 mb-1">Avance cuotas</p>
            <p className="font-bold text-gray-800 text-sm">{cuotasPagadas + cuotasParciales}/{data.num_cuotas} con pago</p>
            <div className="flex justify-center gap-2 mt-1 flex-wrap">
              {cuotasPagadas > 0 && <span className="text-xs bg-green-100 text-green-700 px-1.5 py-0.5 rounded-full font-semibold">{cuotasPagadas} completas</span>}
              {cuotasParciales > 0 && <span className="text-xs bg-yellow-100 text-yellow-700 px-1.5 py-0.5 rounded-full font-semibold">{cuotasParciales} parciales</span>}
              {cuotasMora > 0 && <span className="text-xs bg-red-100 text-red-600 px-1.5 py-0.5 rounded-full font-semibold">{cuotasMora} mora</span>}
              {cuotasPendientesLimpias > 0 && <span className="text-xs bg-gray-100 text-gray-500 px-1.5 py-0.5 rounded-full">{cuotasPendientesLimpias} pend.</span>}
            </div>
          </div>
        </div>

        {/* Si fue refinanciado: mostrar saldo que pasó al nuevo crédito */}
        {data.estado === 'refinanciado' && (
          <div className="mt-3 bg-purple-50 border border-purple-200 rounded-lg p-3 flex justify-between items-center text-sm">
            <span className="text-purple-700">🔄 Saldo que pasó al nuevo crédito:</span>
            <span className="font-bold text-purple-800 text-base">{fmt(totalPendiente)}</span>
          </div>
        )}

        <div className="mt-4">
          <div className="w-full bg-gray-200 rounded-full h-3 overflow-hidden flex">
            <div className="bg-green-500 h-3 transition-all"
              style={{ width: `${(cuotasPagadas / (data.num_cuotas||1)) * 100}%` }} />
            <div className="bg-yellow-400 h-3 transition-all"
              style={{ width: `${(cuotasParciales / (data.num_cuotas||1)) * 100}%` }} />
          </div>
          <div className="flex justify-between items-center mt-1">
            <div className="flex gap-3 text-xs text-gray-400">
              <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-green-500 inline-block"/>completas</span>
              <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-yellow-400 inline-block"/>parciales</span>
            </div>
            <p className="text-xs text-gray-400">
              {Math.round(((cuotasPagadas + cuotasParciales) / (data.num_cuotas||1)) * 100)}% con pago
            </p>
          </div>
        </div>

        {/* ── Panel de score / calificación ─────────────────────────────── */}
        {data.tipo !== 'fiado' && score === null && (
          <div className="mt-4 rounded-xl border border-gray-200 bg-gray-50 p-4 flex items-center gap-3">
            <span className="text-3xl">⏳</span>
            <div>
              <p className="font-semibold text-gray-600">Sin historial de pagos aún</p>
              <p className="text-xs text-gray-400 mt-0.5">La calificación se genera automáticamente cuando el cliente realice su primer pago.</p>
            </div>
          </div>
        )}
        {data.tipo !== 'fiado' && score !== null && (
          <div className={`mt-4 rounded-xl border ${cfg.border} ${cfg.bg} p-4`}>
            <div className="flex items-center justify-between flex-wrap gap-3">
              <div className="flex items-center gap-3">
                <span className="text-4xl">{cfg.emoji}</span>
                <div>
                  <p className="text-xs text-gray-500 uppercase tracking-wide font-semibold">Calificación del cliente</p>
                  <p className={`text-xl font-bold ${cfg.text}`}>{cfg.label}</p>
                  <p className="text-xs text-gray-500 mt-0.5">{cfg.desc}</p>
                </div>
              </div>
              <div className="text-right">
                <p className="text-xs text-gray-400">Puntaje</p>
                <p className={`text-3xl font-black ${cfg.text}`}>{score}</p>
                <p className="text-xs text-gray-400">/ 100</p>
              </div>
            </div>

            {/* Barra de score con los 4 niveles */}
            <div className="mt-3">
              <div className="relative w-full h-4 rounded-full overflow-hidden bg-gradient-to-r from-orange-500 via-gray-400 via-yellow-400 to-cyan-400">
                <div className="absolute inset-y-0 right-0 bg-black/20 rounded-full transition-all"
                  style={{ width: `${100 - score}%` }} />
              </div>
              <div className="flex justify-between text-xs mt-1 text-gray-400">
                <span>🥉 Bronce</span>
                <span>🥈 Plata</span>
                <span>🥇 Oro</span>
                <span>💎 Diamante</span>
              </div>
            </div>

            {/* Mini tabla de criterios */}
            <div className="grid grid-cols-3 gap-2 mt-3 text-center text-xs">
              {(() => {
                const cuotas = data.cuotas || []
                const hoyStr2 = new Date().toISOString().split('T')[0]
                const ev = cuotas.filter(c => c.fecha_vencimiento !== '2099-12-31' && (
                  c.estado === 'pagada' || c.estado === 'parcial' || c.fecha_vencimiento?.split('T')[0] <= hoyStr2
                ))
                const pag = ev.filter(c => c.estado === 'pagada').length
                const par = ev.filter(c => c.estado === 'parcial').length
                const mor = ev.filter(c => c.estado !== 'pagada' && c.estado !== 'parcial' && parseFloat(c.monto_cuota) - parseFloat(c.monto_pagado||0) > 0).length
                return (
                  <>
                    <div className="bg-white/70 rounded-lg p-2">
                      <p className="text-green-600 font-bold text-base">{pag}</p>
                      <p className="text-gray-500">Pagadas a tiempo</p>
                    </div>
                    <div className="bg-white/70 rounded-lg p-2">
                      <p className="text-yellow-600 font-bold text-base">{par}</p>
                      <p className="text-gray-500">Abonos parciales</p>
                    </div>
                    <div className="bg-white/70 rounded-lg p-2">
                      <p className="text-red-600 font-bold text-base">{mor}</p>
                      <p className="text-gray-500">En mora</p>
                    </div>
                  </>
                )
              })()}
            </div>
          </div>
        )}

        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mt-4 text-sm text-gray-600">
          <div className="bg-gray-50 rounded-lg px-3 py-2">
            <p className="text-xs text-gray-400 mb-0.5">📅 Fecha de desembolso</p>
            <p className="font-bold text-gray-800">
              {fechaDesembolsoObj ? fechaDesembolsoObj.toLocaleDateString('es-CO', {day:'2-digit', month:'long', year:'numeric'}) : '—'}
            </p>
          </div>
          {data.metodo_desembolso && (
            <div className="bg-gray-50 rounded-lg px-3 py-2">
              <p className="text-xs text-gray-400 mb-0.5">💸 Desembolso</p>
              <p className="font-semibold text-gray-700">
                {({efectivo:'💵 Efectivo',transferencia:'🏦 Transferencia',nequi:'📱 Nequi',daviplata:'📱 Daviplata',llave_breb:'🔑 Llave Bre-B',otro:'Otro'})[data.metodo_desembolso] || data.metodo_desembolso}
              </p>
              {(data.entidad_desembolso || data.referencia_desembolso) && (
                <p className="text-[11px] text-gray-500 mt-0.5">
                  {[data.entidad_desembolso, data.referencia_desembolso].filter(Boolean).join(' · ')}
                </p>
              )}
            </div>
          )}
          {data.tipo !== 'fiado' && data.tipo !== 'adelanto' && (
            <>
              <div className="bg-gray-50 rounded-lg px-3 py-2">
                <p className="text-xs text-gray-400 mb-0.5">Tasa</p>
                <p className="font-semibold text-gray-700">{data.tasa_interes}% {data.periodo_tasa}</p>
                {data.interes_fijo && (
                  <span className="inline-block mt-1 text-[10px] font-bold bg-cyan-100 text-cyan-700 px-1.5 py-0.5 rounded-full"
                    title="Interés fijo: no baja aunque se abone a capital">
                    ❄️ Fijo
                  </span>
                )}
              </div>
              <div className="bg-gray-50 rounded-lg px-3 py-2">
                <p className="text-xs text-gray-400 mb-0.5">Método</p>
                <p className="font-semibold text-gray-700 capitalize">{data.metodo_calculo}</p>
              </div>
              <div className="bg-gray-50 rounded-lg px-3 py-2">
                <p className="text-xs text-gray-400 mb-0.5">Frecuencia</p>
                <p className="font-semibold text-gray-700 capitalize">{data.frecuencia_cobro}</p>
              </div>
            </>
          )}
        </div>
        {data.descripcion_bien && (
          <p className="mt-3 text-sm text-gray-600">
            <span className="font-medium">Bien:</span> {data.descripcion_bien}
          </p>
        )}
      </div>

      {/* Tabla cuotas */}
      <div className="bg-white rounded-xl border overflow-hidden">
        <div className="px-6 py-4 border-b flex justify-between items-center gap-3 flex-wrap">
          <h3 className="font-semibold text-gray-700">Tabla de cuotas</h3>
          <div className="flex items-center gap-2 flex-wrap">
            {/* Inyectar dinero nuevo también en créditos SIN interés congelado
                (para los congelados, el mismo botón ya existe más abajo, junto
                a la nota de interés fijo). */}
            {puedeInyectarNormal && (
              <Link href={urlRefinanciarNormalMasInyeccion}
                title="Refinancia el saldo pendiente y súmale dinero nuevo en un solo crédito"
                className="inline-flex items-center gap-1.5 text-sm bg-teal-600 text-white px-3 py-1.5 rounded-lg hover:bg-teal-700 transition-colors">
                💵 Refinanciar + prestar más
              </Link>
            )}
            {['refinanciado','saldado'].includes(data.estado) ? (
              <span className="text-sm px-3 py-1.5 rounded-lg bg-gray-100 text-gray-400 cursor-not-allowed select-none" title={data.estado === 'refinanciado' ? 'Crédito refinanciado — los cobros se registran en el nuevo crédito' : 'Crédito saldado'}>
                Registrar cobro
              </span>
            ) : (
              <Link href={`/cobros?producto_id=${data.id}`} className="text-sm bg-primary-600 text-white px-3 py-1.5 rounded-lg hover:bg-primary-700">
                Registrar cobro
              </Link>
            )}
          </div>
        </div>
        {/* Tabla de cuotas — columnas compactas, números alineados (tabular-nums),
            scroll horizontal en pantallas angostas para no cortar Estado/Mora.
            Los resúmenes (capital que debe hoy, conteo de estados) van en una
            franja debajo de la tabla para no ensanchar ninguna columna. */}
        <div className="overflow-x-auto">
        {/* Cuadrícula tipo Excel: cada celda con su borde, para que el analista no
            confunda la información de una celda con la de la vecina. */}
        <table className="w-full min-w-[680px] text-xs xl:text-sm tabular-nums border-collapse [&_th]:border [&_td]:border [&_th]:border-gray-300 [&_td]:border-gray-300">
          <thead className="bg-gray-50 text-gray-500 uppercase text-[11px] tracking-wide">
            <tr className="leading-tight align-bottom">
              <th className="text-left px-1 xl:px-1.5 py-2.5 w-7 xl:w-10">#</th>
              {data.tipo !== 'fiado' && <th className="text-left px-1 xl:px-1.5 py-2.5"><span className="xl:hidden">Vence</span><span className="hidden xl:inline">Vencimiento</span></th>}
              <th className="text-right px-1 xl:px-1.5 py-2.5">Cuota</th>
              <th className="text-right px-1 xl:px-1.5 py-2.5 hidden xl:table-cell">Capital</th>
              <th className="text-right px-1 xl:px-1.5 py-2.5 hidden xl:table-cell">Interés</th>
              {/* iPad / pantallas < 1280 px: Capital e Interés en una columna de dos renglones (mismos colores) */}
              <th className="text-right px-1 xl:px-1.5 py-2.5 xl:hidden"><span className="text-blue-600">Capital</span><br /><span className="text-orange-500">Interés</span></th>
              <th className="text-right px-1 xl:px-1.5 py-2.5">Pagado</th>
              <th className="text-right px-1 xl:px-1.5 py-2.5 bg-purple-50 text-purple-700 cursor-help !border-x-2 !border-purple-300"
                title="Lo que el cliente debía justo antes de pagar esta cuota: capital pendiente en ese momento + interés del período. Se calcula con lo registrado en cada pago (no cambia con recálculos posteriores).">
                Debía antes del pago ⓘ
              </th>
              <th className="text-right px-1 xl:px-1.5 py-2.5 bg-emerald-50 text-emerald-700 cursor-help !border-r-2 !border-r-emerald-300"
                title="Lo que quedó debiendo el cliente después del pago de esta cuota: saldo de capital + interés de la siguiente cuota (+ interés pendiente de esta cuota si el pago no lo cubrió).">
                Quedó debiendo ⓘ
              </th>
              <th className="text-right px-1 xl:px-1.5 py-2.5">Pendiente</th>
              <th className="text-center px-1 xl:px-1.5 py-2.5">Estado / mora</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {(data.cuotas||[]).map((c, idx) => {
              const pend = Math.max(0, parseFloat(c.monto_cuota) - parseFloat(c.monto_pagado||0))
              const base = saldoAntesPorCuota[c.id]
              // Interés de la SIGUIENTE cuota (el que corre sobre el saldo que quedó):
              //   - si la siguiente ya tiene pagos → su interés pagado (inmutable; si es parcial, el de la cuota)
              //   - si aún no tiene pagos → el interés programado de esa cuota (abono_interes actual)
              const sig = (data.cuotas||[])[idx + 1]
              const interesSiguiente = !sig ? 0 : (() => {
                const bs = saldoAntesPorCuota[sig.id]
                if (bs) return sig.estado === 'pagada' ? bs.interes : Math.max(bs.interes, parseFloat(sig.abono_interes || 0))
                return parseFloat(sig.abono_interes || 0)
              })()
              const antes = base ? (() => {
                const interesPeriodo = c.estado === 'pagada'
                  ? base.interes
                  : Math.max(base.interes, parseFloat(c.abono_interes || 0))
                const interesPendiente = Math.max(0, interesPeriodo - base.interes)
                return { ...base, interes: interesPeriodo, total: base.capitalAntes + interesPeriodo, interesPendiente,
                         interesSiguiente, quedo: base.capitalDespues + interesPendiente + interesSiguiente }
              })() : null
              return (
              <tr key={c.id} className={`whitespace-nowrap hover:bg-gray-50 ${c.estado==='mora'?'bg-red-50':c.estado==='pagada'?'bg-green-50/30':c.estado==='parcial'?'bg-yellow-50/40':''}`}>
                <td className="px-1 xl:px-1.5 py-2 font-medium text-gray-700">{c.numero_cuota}</td>
                {data.tipo !== 'fiado' && (
                  <td className="px-1 xl:px-1.5 py-2 text-gray-500">{new Date(String(c.fecha_vencimiento).split('T')[0] + 'T12:00:00').toLocaleDateString('es-CO')}</td>
                )}
                <td className="px-1 xl:px-1.5 py-2 text-right font-semibold">{fmt(c.monto_cuota)}</td>
                <td className="px-1 xl:px-1.5 py-2 text-right text-blue-600 hidden xl:table-cell">{fmt(c.abono_capital)}</td>
                <td className="px-1 xl:px-1.5 py-2 text-right text-orange-500 hidden xl:table-cell">{fmt(c.abono_interes)}</td>
                <td className="px-1 xl:px-1.5 py-2 text-right leading-tight xl:hidden">
                  <div className="text-blue-600">{fmt(c.abono_capital)}</div>
                  <div className="text-orange-500">{fmt(c.abono_interes)}</div>
                </td>
                <td className="px-1 xl:px-1.5 py-2 text-right text-green-600">{fmt(c.monto_pagado)}</td>
                <td className="px-1 xl:px-1.5 py-2 text-right bg-purple-50/50 !border-x-2 !border-purple-300"
                  title={antes ? `Antes del recibo ${antes.recibo || ''}${antes.numPagos > 1 ? ` (primer pago de ${antes.numPagos})` : ''}` : 'Esta cuota aún no tiene pagos'}>
                  {antes ? (
                    <div className="leading-tight">
                      <span className="text-sm xl:text-base font-bold text-purple-700">{fmt(antes.total)}</span>
                      {/* Desglose legible para el analista de créditos: mismo color que las columnas Capital (azul) e Interés (naranja) */}
                      <div className="text-xs xl:text-sm font-semibold mt-0.5">
                        <div className="text-blue-600">Cap. {fmt(antes.capitalAntes)}</div>
                        <div className="text-orange-500">+ Int. {fmt(antes.interes)}</div>
                      </div>
                    </div>
                  ) : <span className="text-gray-300">—</span>}
                </td>
                <td className="px-1 xl:px-1.5 py-2 text-right bg-emerald-50/50 !border-r-2 !border-r-emerald-300"
                  title={antes ? `Después del recibo ${antes.reciboFinal || ''}: saldo de capital ${fmt(antes.capitalDespues)}${antes.interesPendiente > 0.5 ? ` + interés pendiente de esta cuota ${fmt(antes.interesPendiente)}` : ''}${antes.interesSiguiente > 0.5 ? ` + interés de la siguiente cuota ${fmt(antes.interesSiguiente)}` : ''} = ${fmt(antes.quedo)}` : 'Esta cuota aún no tiene pagos'}>
                  {antes ? (
                    <div className="leading-tight">
                      <span className="text-sm xl:text-base font-bold text-emerald-700">{fmt(antes.quedo)}</span>
                      <div className="text-xs xl:text-sm font-semibold mt-0.5">
                        <div className="text-blue-600">Cap. {fmt(antes.capitalDespues)}</div>
                        {antes.interesPendiente > 0.5 && <div className="text-red-600">+ Int. pend. {fmt(antes.interesPendiente)}</div>}
                        {antes.interesSiguiente > 0.5 && <div className="text-orange-500">+ Int. sig. {fmt(antes.interesSiguiente)}</div>}
                      </div>
                    </div>
                  ) : <span className="text-gray-300">—</span>}
                </td>
                <td className="px-1 xl:px-1.5 py-2 text-right">
                  {pend > 0
                    ? <span className="font-bold text-red-600">{fmt(pend)}</span>
                    : <span className="text-gray-300">—</span>
                  }
                </td>
                <td className="px-1 xl:px-1.5 py-2 text-center">
                  <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${estadoColor[c.estado]||estadoColor.pendiente}`}>
                    {c.estado}
                  </span>
                  {c.dias_mora > 0 && (
                    <div className="text-xs text-red-600 font-semibold mt-0.5">{c.dias_mora} días de mora</div>
                  )}
                </td>
              </tr>
              )
            })}
          </tbody>
          {/* ── TOTALES ── */}
          <tfoot className="border-t-2 border-gray-300 bg-gray-50 font-bold text-xs xl:text-sm">
            <tr className="whitespace-nowrap">
              <td className="px-1 xl:px-1.5 py-2.5 text-gray-600 uppercase text-xs tracking-wide whitespace-normal xl:whitespace-nowrap leading-tight"
                colSpan={data.tipo !== 'fiado' ? 2 : 1}>
                {/* En iPad se parte en dos renglones: si no, ensancha # + Vencimiento y la tabla no cabe */}
                Totales <span className="whitespace-nowrap">({data.cuotas?.length || 0} cuotas)</span>
              </td>
              <td className="px-1 xl:px-1.5 py-2.5 text-right text-gray-800">
                {fmt(data.cuotas?.reduce((s,c) => s + parseFloat(c.monto_cuota||0), 0) || 0)}
              </td>
              <td className="px-1 xl:px-1.5 py-2.5 text-right text-blue-700 hidden xl:table-cell">
                {fmt(data.cuotas?.reduce((s,c) => s + parseFloat(c.abono_capital||0), 0) || 0)}
              </td>
              <td className="px-1 xl:px-1.5 py-2.5 text-right text-orange-600 hidden xl:table-cell">
                {fmt(data.cuotas?.reduce((s,c) => s + parseFloat(c.abono_interes||0), 0) || 0)}
              </td>
              <td className="px-1 xl:px-1.5 py-2.5 text-right leading-tight xl:hidden">
                <div className="text-blue-700">{fmt(data.cuotas?.reduce((s,c) => s + parseFloat(c.abono_capital||0), 0) || 0)}</div>
                <div className="text-orange-600">{fmt(data.cuotas?.reduce((s,c) => s + parseFloat(c.abono_interes||0), 0) || 0)}</div>
              </td>
              <td className="px-1 xl:px-1.5 py-2.5 text-right text-green-700">
                {fmt(data.cuotas?.reduce((s,c) => s + parseFloat(c.monto_pagado||0), 0) || 0)}
              </td>
              <td className="px-1 xl:px-1.5 py-2.5 bg-purple-50/50 !border-x-2 !border-purple-300" />
              <td className="px-1 xl:px-1.5 py-2.5 bg-emerald-50/50 !border-r-2 !border-r-emerald-300" />
              <td className="px-1 xl:px-1.5 py-2.5 text-right text-red-600">
                {fmt(data.cuotas?.reduce((s,c) => s + Math.max(0, parseFloat(c.monto_cuota||0) - parseFloat(c.monto_pagado||0)), 0) || 0)}
              </td>
              <td />
            </tr>
          </tfoot>
        </table>
        </div>

        {/* Franja de resumen debajo de la tabla. El total de la columna Capital es
            el capital de TODO el crédito (pagado + pendiente); lo que falta por
            cobrar de capital hoy es saldoCapitalPendiente. */}
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-3 border-t border-gray-200 bg-white text-xs text-gray-500">
          <div className="flex flex-wrap gap-x-6 gap-y-1">
            {saldoCapitalPendiente > 0.5 && (
              <span title="Capital que el cliente debe hoy, sin intereses futuros (referencia para liquidar)">
                Debe de capital hoy: <strong className="text-red-600 text-sm">{fmt(saldoCapitalPendiente)}</strong>
              </span>
            )}
            <span>
              <span className="inline-block w-2.5 h-2.5 rounded-sm bg-purple-200 align-middle mr-1" />
              <b className="text-purple-700">Debía antes del pago</b> = capital pendiente en ese momento + interés del período
            </span>
            <span>
              <span className="inline-block w-2.5 h-2.5 rounded-sm bg-emerald-200 align-middle mr-1" />
              <b className="text-emerald-700">Quedó debiendo</b> = saldo de capital después del pago + interés de la siguiente cuota (<b className="text-orange-500">Int. sig.</b>)
            </span>
          </div>
          <span>
            {data.cuotas?.filter(c=>c.estado==='pagada').length || 0} pagadas ·{' '}
            {data.cuotas?.filter(c=>c.estado==='parcial').length || 0} parciales ·{' '}
            {data.cuotas?.filter(c=>c.estado==='pendiente').length || 0} pendientes
          </span>
        </div>

        {/* Nota: el total de la columna Capital ($500.000 ej.) es el capital DEL
            CRÉDITO COMPLETO (lo que ya se pagó + lo que falta) — no es lo que falta
            por cobrar. Aclarar aparte cuánto capital falta evita que el usuario
            confunda ambos números al mirar la tabla. */}
        {data.interes_fijo && saldoCapitalPendiente > 0.5 && (
          <div className="px-6 py-4 bg-cyan-50 border-t border-cyan-200 text-sm text-cyan-800 flex items-start gap-2.5">
            <span className="text-lg leading-none">❄️</span>
            <div className="flex-1">
              <p>
                <strong>Este crédito tiene el interés congelado</strong>: el interés de cada cuota se calcula siempre
                sobre el capital original ({fmt(data.monto_capital)}) y no baja aunque se abone a capital. El total de
                la columna "Capital" de la tabla ({fmt(data.cuotas?.reduce((s,c) => s + parseFloat(c.abono_capital||0), 0) || 0)}) es el
                capital de <em>todo</em> el crédito (pagado + pendiente) — lo que realmente falta por cobrar de capital
                es <strong>{fmt(saldoCapitalPendiente)}</strong>.
              </p>
              {puedeRefinanciarCapitalFijo && (
                <div className="flex flex-wrap gap-2 mt-3">
                  <Link href={urlRefinanciarCapitalFijo}
                    className="inline-flex items-center gap-1.5 bg-cyan-600 text-white px-3 py-1.5 rounded-lg text-xs font-semibold hover:bg-cyan-700 transition-colors">
                    ❄️ Refinanciar solo capital ({fmt(saldoCapitalPendiente)})
                  </Link>
                  <Link href={urlRefinanciarMasInyeccion}
                    className="inline-flex items-center gap-1.5 bg-teal-600 text-white px-3 py-1.5 rounded-lg text-xs font-semibold hover:bg-teal-700 transition-colors">
                    💵 Refinanciar + prestar más
                  </Link>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Historial de inyección de capital: si este crédito nació de un
            "Refinanciar + prestar más", deja constancia de cuánto era saldo
            que venía del crédito anterior vs. cuánto fue dinero nuevo
            prestado ese día — para poder decirle al cliente "tenías tanto,
            te presté tanto más". */}
        {Number(data.monto_inyectado) > 0.5 && (
          <div className="px-6 py-4 bg-teal-50 border-t border-teal-200 text-sm text-teal-800 flex items-start gap-2.5">
            <span className="text-lg leading-none">💵</span>
            <div className="flex-1">
              <p>
                <strong>Este crédito incluye dinero nuevo inyectado</strong> al refinanciar
                {data.ref_origen ? <> el crédito <strong>{data.ref_origen}</strong></> : ' un crédito anterior'} el{' '}
                <strong>
                  {fechaDesembolsoObj ? fechaDesembolsoObj.toLocaleDateString('es-CO', {day:'2-digit', month:'long', year:'numeric'}) : '—'}
                </strong>:
              </p>
              <div className="flex flex-wrap gap-x-6 gap-y-1 mt-2 text-sm">
                <span>Saldo que venía refinanciado: <strong>{fmt(Number(data.monto_capital) - Number(data.monto_inyectado))}</strong></span>
                <span>Dinero nuevo prestado ese día: <strong className="text-teal-900">{fmt(Number(data.monto_inyectado))}</strong></span>
                <span>Capital total del crédito: <strong>{fmt(Number(data.monto_capital))}</strong></span>
              </div>
            </div>
          </div>
        )}

        {/* Trazabilidad de "Unificar Créditos" (ver CLAUDE.md §21): este
            crédito consolidó el capital pendiente de varios créditos
            anteriores en uno solo. Se lista cada origen con lo que aportó,
            para poder reconstruir "de dónde salió" este capital. */}
        {data.unificado_desde?.length > 0 && (
          <div className="px-6 py-4 bg-indigo-50 border-t border-indigo-200 text-sm text-indigo-800">
            <p className="font-bold flex items-center gap-1.5 mb-2">
              🔗 Este crédito unificó {data.unificado_desde.length} créditos anteriores
            </p>
            <div className="space-y-1.5">
              {data.unificado_desde.map(o => (
                <div key={o.credito_origen_id} className="flex justify-between items-center bg-white/60 rounded-lg px-3 py-1.5">
                  <Link href={`/prestamos/${o.credito_origen_id}`} className="font-medium hover:underline">
                    {o.referencia || o.credito_origen_id}
                  </Link>
                  <span className="font-bold">{fmt(o.capital_aportado)}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Este crédito fue absorbido en una unificación posterior */}
        {data.unificado_en && (
          <div className="px-6 py-4 bg-indigo-50 border-t border-indigo-200 text-sm text-indigo-800 flex items-start gap-2.5">
            <span className="text-lg leading-none">🔗</span>
            <p className="flex-1">
              <strong>Este crédito fue unificado</strong> junto con otros en el crédito{' '}
              <Link href={`/prestamos/${data.unificado_en.credito_nuevo_id}`} className="font-bold underline">
                {data.unificado_en.referencia || data.unificado_en.credito_nuevo_id}
              </Link>
              {' '}el {new Date(String(data.unificado_en.fecha_creacion).split('T')[0] + 'T12:00:00').toLocaleDateString('es-CO', {day:'2-digit', month:'long', year:'numeric'})},
              aportando <strong>{fmt(data.unificado_en.capital_aportado)}</strong> de capital.
            </p>
          </div>
        )}
      </div>

      {/* Historial de pagos */}
      {pagos.length > 0 && (
        <div className="bg-white rounded-xl border overflow-hidden">
          <div className="px-6 py-4 border-b flex justify-between items-center flex-wrap gap-2">
            <div className="flex items-center gap-3">
              <h3 className="font-semibold text-gray-700">💳 Historial de pagos ({pagos.length})</h3>
              {data.referencia && (
                <span className="text-xs font-bold font-mono bg-indigo-50 text-indigo-600 px-2.5 py-1 rounded-lg border border-indigo-200">
                  {data.referencia}
                </span>
              )}
            </div>
            {(() => {
              const totalEnPagos  = pagos.reduce((s,p) => s + parseFloat(p.monto), 0)
              const totalEnCuotas = data.cuotas?.reduce((s,c) => s + parseFloat(c.monto_pagado||0), 0) || 0
              const diff = Math.abs(totalEnCuotas - totalEnPagos)
              if (diff <= 1) return null

              // Detectar si hay liquidación anticipada con descuento
              const pagoLiquidacion = pagos.find(p => p.notas?.includes('LIQUIDACIÓN ANTICIPADA'))
              if (pagoLiquidacion) {
                const descuentoTexto = pagoLiquidacion.notas?.match(/Descuento aplicado:\s*([\d.,]+)/)?.[1]
                return (
                  <div className="bg-green-50 border border-green-200 rounded-lg px-3 py-1.5 text-xs text-green-700">
                    💡 Diferencia de {fmt(diff)} por <strong>liquidación anticipada con descuento</strong>.
                    {descuentoTexto && <span> Intereses perdonados: <strong>${descuentoTexto}</strong>.</span>}
                    {' '}Las cuotas restantes se cerraron automáticamente.
                  </div>
                )
              }

              return (
                <div className="bg-amber-50 border border-amber-200 rounded-lg px-3 py-1.5 text-xs text-amber-700">
                  ⚠️ Los pagos registrados ({fmt(totalEnPagos)}) difieren de lo marcado en cuotas ({fmt(totalEnCuotas)}). Puede haber ajustes manuales en la BD.
                </div>
              )
            })()}
          </div>
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-gray-500 uppercase text-xs">
              <tr>
                <th className="text-left px-4 py-3">Recibo</th>
                <th className="text-left px-4 py-3">Fecha pago</th>
                {data.tipo !== 'fiado' && <th className="text-left px-4 py-3">Cuota</th>}
                <th className="text-right px-4 py-3">Monto</th>
                <th className="text-left px-4 py-3">Método</th>
                <th className="text-left px-4 py-3">Registró</th>
                <th className="text-left px-4 py-3">Notas</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {pagos.map(p => (
                <tr key={p.id} className="hover:bg-gray-50">
                  <td className="px-4 py-2.5 font-mono text-xs text-gray-500">{p.numero_recibo}</td>
                  <td className="px-4 py-2.5 font-medium text-gray-700">
                    {new Date(p.fecha_pago).toLocaleDateString('es-CO')}
                    <span className="ml-2 text-xs text-gray-400">
                      {new Date(p.fecha_pago).toLocaleTimeString('es-CO', {hour:'2-digit',minute:'2-digit'})}
                    </span>
                  </td>
                  {data.tipo !== 'fiado' && (
                    <td className="px-4 py-2.5 text-gray-500">
                      {parseFloat(p.monto) > parseFloat(p.monto_cuota)
                        ? <span className="bg-green-100 text-green-700 text-xs font-semibold px-2 py-0.5 rounded-full">
                            Múltiples cuotas
                          </span>
                        : `#${p.numero_cuota}`
                      }
                    </td>
                  )}
                  <td className="px-4 py-2.5 text-right font-semibold text-green-600">
                    {fmt(p.monto)}
                  </td>
                  <td className="px-4 py-2.5">
                    <span className="bg-gray-100 text-gray-600 text-xs px-2 py-0.5 rounded-full capitalize">
                      {p.metodo_pago}
                    </span>
                  </td>
                  <td className="px-4 py-2.5">
                    <span className="text-xs font-medium text-gray-700">👤 {p.usuario_nombre || 'Sistema'}</span>
                  </td>
                  <td className="px-4 py-2.5 text-xs text-gray-400">{p.notas || '—'}</td>
                </tr>
              ))}
            </tbody>
            <tfoot className="bg-gray-50 border-t">
              <tr>
                <td colSpan={data.tipo === 'fiado' ? 2 : 3} className="px-4 py-2.5 text-xs font-semibold text-gray-500 uppercase">
                  Total cobrado
                </td>
                <td className="px-4 py-2.5 text-right font-bold text-green-700">
                  {fmt(pagos.reduce((s,p) => s + parseFloat(p.monto), 0))}
                </td>
                <td colSpan={3} />
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      {/* ── Historial de retornos (solo inversiones internas) ───────────────── */}
      {data.empresa_id && (data.retornos?.length > 0) && (
        <div className="bg-white rounded-xl border overflow-hidden">
          <div className="px-6 py-4 border-b flex items-center justify-between">
            <div className="flex items-center gap-3">
              <h3 className="font-semibold text-gray-700">📥 Retornos de esta inversión</h3>
              <span className="text-xs bg-violet-100 text-violet-700 font-bold px-2.5 py-1 rounded-lg">
                {data.retornos.length} registros
              </span>
            </div>
            {(() => {
              const totalCap = data.retornos.reduce((s,r) => s + parseFloat(r.monto_capital||0), 0)
              const totalInt = data.retornos.reduce((s,r) => s + parseFloat(r.monto_interes||0), 0)
              return (
                <div className="flex gap-4 text-sm">
                  <div className="text-right">
                    <p className="text-xs text-gray-400">Capital recibido</p>
                    <p className="font-bold text-blue-600">{fmt(totalCap)}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-xs text-gray-400">Ganancia total</p>
                    <p className="font-bold text-emerald-600">{fmt(totalInt)}</p>
                  </div>
                </div>
              )
            })()}
          </div>
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-gray-500 uppercase text-xs">
              <tr>
                <th className="text-left px-4 py-3">Fecha</th>
                <th className="text-right px-4 py-3">Capital</th>
                <th className="text-right px-4 py-3">Interés / Ganancia</th>
                <th className="text-right px-4 py-3">Total</th>
                <th className="text-left px-4 py-3">Notas</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {data.retornos.map(r => (
                <tr key={r.id} className="hover:bg-gray-50">
                  <td className="px-4 py-2.5 text-gray-600">
                    {new Date(String(r.fecha_retorno).split('T')[0] + 'T12:00:00').toLocaleDateString('es-CO', {day:'2-digit', month:'short', year:'numeric'})}
                  </td>
                  <td className="px-4 py-2.5 text-right text-blue-600 font-semibold">
                    {fmt(r.monto_capital)}
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    {parseFloat(r.monto_interes||0) > 0
                      ? <span className="font-bold text-emerald-600">+ {fmt(r.monto_interes)}</span>
                      : <span className="text-gray-300">—</span>}
                  </td>
                  <td className="px-4 py-2.5 text-right font-bold text-gray-800">
                    {fmt(parseFloat(r.monto_capital||0) + parseFloat(r.monto_interes||0))}
                  </td>
                  <td className="px-4 py-2.5 text-xs text-gray-400">
                    {r.notas?.includes('COBRO FINAL')
                      ? <span className="bg-emerald-100 text-emerald-700 font-bold px-2 py-0.5 rounded-full">🏁 Cobro final</span>
                      : (r.notas || '—')}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot className="border-t-2 border-gray-300 bg-violet-50 font-bold text-sm">
              <tr>
                <td className="px-4 py-3 text-violet-700 text-xs uppercase tracking-wide">Total</td>
                <td className="px-4 py-3 text-right text-blue-700">
                  {fmt(data.retornos.reduce((s,r) => s + parseFloat(r.monto_capital||0), 0))}
                </td>
                <td className="px-4 py-3 text-right text-emerald-700">
                  {fmt(data.retornos.reduce((s,r) => s + parseFloat(r.monto_interes||0), 0))}
                </td>
                <td className="px-4 py-3 text-right text-violet-800">
                  {fmt(data.retornos.reduce((s,r) => s + parseFloat(r.monto_capital||0) + parseFloat(r.monto_interes||0), 0))}
                </td>
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      {/* Modal Convertir a préstamo */}
      {modalConvertir && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl w-full max-w-sm shadow-2xl overflow-hidden">
            <div className="bg-teal-600 px-6 py-4">
              <p className="text-white font-bold text-lg">🔀 Convertir a préstamo con cuotas</p>
              <p className="text-teal-200 text-xs mt-0.5">Se genera un plan de pagos sobre el saldo actual</p>
            </div>
            <div className="p-5 space-y-4">
              {/* Info del saldo */}
              <div className="bg-teal-50 border border-teal-200 rounded-xl p-3 flex justify-between items-center">
                <span className="text-sm text-teal-700 font-medium">Saldo a convertir</span>
                <span className="font-black text-teal-700 text-lg">{fmt(saldoPendiente)}</span>
              </div>

              {convertError && <p className="text-red-500 text-sm bg-red-50 rounded-lg px-3 py-2">{convertError}</p>}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-gray-600 block mb-1">Tasa (%)</label>
                  <input type="number" step="0.01" min="0"
                    className="w-full border rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-teal-500"
                    value={convertForm.tasa} onChange={e => setC('tasa', e.target.value)} />
                </div>
                <div>
                  <label className="text-xs font-semibold text-gray-600 block mb-1">Período tasa</label>
                  <div className="w-full border rounded-xl px-3 py-2 text-sm bg-gray-50 text-gray-500 select-none">
                    Mensual
                  </div>
                </div>
                <div>
                  <label className="text-xs font-semibold text-gray-600 block mb-1">N° cuotas</label>
                  <input type="number" min="1"
                    className="w-full border rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-teal-500"
                    value={convertForm.num_cuotas} onChange={e => setC('num_cuotas', e.target.value)} />
                </div>
                <div>
                  <label className="text-xs font-semibold text-gray-600 block mb-1">Frecuencia</label>
                  <select className="w-full border rounded-xl px-3 py-2 text-sm"
                    value={convertForm.frecuencia_cobro} onChange={e => setC('frecuencia_cobro', e.target.value)}>
                    {['diario','semanal','quincenal','mensual'].map(p => <option key={p}>{p}</option>)}
                  </select>
                </div>
                <div className="col-span-2">
                  <label className="text-xs font-semibold text-gray-600 block mb-1">Método de cálculo</label>
                  <select className="w-full border rounded-xl px-3 py-2 text-sm"
                    value={convertForm.metodo_calculo} onChange={e => setC('metodo_calculo', e.target.value)}>
                    <option value="plano">Interés plano</option>
                    <option value="frances">Sistema francés</option>
                  </select>
                </div>
                <div className="col-span-2">
                  <label className="text-xs font-semibold text-gray-600 block mb-1">Fecha primer pago *</label>
                  <input type="date"
                    className="w-full border rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-teal-500"
                    value={convertForm.fecha_primer_pago} onChange={e => setC('fecha_primer_pago', e.target.value)} />
                </div>
              </div>

              <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-700">
                ⚠️ La cuenta abierta quedará como <strong>refinanciada</strong> y se creará un nuevo préstamo con el plan de cuotas generado automáticamente.
              </div>

              <div className="flex gap-3">
                <button onClick={() => setModalConvertir(false)}
                  className="flex-1 border rounded-xl py-2.5 text-sm text-gray-600 hover:bg-gray-50">
                  Cancelar
                </button>
                <button onClick={confirmarConversion} disabled={convirtiendo}
                  className="flex-1 bg-teal-600 text-white rounded-xl py-2.5 text-sm font-bold hover:bg-teal-700 disabled:opacity-50">
                  {convirtiendo ? 'Generando...' : '✅ Convertir y generar cuotas'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Banner éxito liquidación */}
      {liquidOk && (
        <div className="bg-emerald-50 border border-emerald-300 rounded-xl px-5 py-4 flex justify-between items-start">
          <div>
            <p className="font-bold text-emerald-700 text-base">✅ Crédito liquidado — {liquidOk.numero_recibo}</p>
            <p className="text-sm text-emerald-600 mt-1">
              Valor cobrado: <strong>{fmt(liquidOk.monto_acordado)}</strong>
              {liquidOk.descuento > 0 && (
                <span className="ml-2 text-emerald-500">· Descuento aplicado: {fmt(liquidOk.descuento)}</span>
              )}
            </p>
            <p className="text-xs text-emerald-500 mt-0.5">{liquidOk.cuotas_cerradas} cuota(s) cerradas automáticamente</p>
          </div>
          <button onClick={() => setLiquidOk(null)} className="text-emerald-400 hover:text-emerald-600">✕</button>
        </div>
      )}

      {/* Modal liquidación anticipada */}
      {modalLiquidar && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl w-full max-w-sm shadow-2xl overflow-hidden">
            {/* Header */}
            <div className="bg-emerald-600 px-6 py-4">
              <p className="text-white font-bold text-lg">💵 Liquidar crédito anticipado</p>
              <p className="text-emerald-200 text-xs mt-0.5">El cliente recoge el crédito con valor acordado</p>
            </div>

            <div className="p-5 space-y-4">
              {/* Info del saldo real */}
              <div className="bg-gray-50 rounded-xl p-4 space-y-2 text-sm">
                <div className="flex justify-between">
                  <span className="text-gray-500">Saldo total (capital + interés)</span>
                  <span className="font-bold text-gray-800">{fmt(saldoPendiente)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-amber-600 font-medium">💰 Solo capital pendiente</span>
                  <span className="font-bold text-amber-700">{fmt(saldoCapitalPendiente)}</span>
                </div>
                <div className="flex justify-between border-t pt-2">
                  <span className="text-gray-500">Intereses que se perdonarían</span>
                  <span className="font-medium text-orange-400">{fmt(Math.max(0, saldoPendiente - saldoCapitalPendiente))}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-500">Cuotas por cerrar</span>
                  <span className="font-semibold">{data.cuotas?.filter(c => c.estado !== 'pagada').length || 0}</span>
                </div>
                {parseFloat(liquidForm.monto) > 0 && parseFloat(liquidForm.monto) < saldoPendiente && parseFloat(liquidForm.monto) >= saldoCapitalPendiente && (
                  <div className="flex justify-between border-t pt-2">
                    <span className="text-orange-500 font-medium">Intereses perdonados</span>
                    <span className="font-bold text-orange-500">{fmt(saldoPendiente - parseFloat(liquidForm.monto))}</span>
                  </div>
                )}
                {parseFloat(liquidForm.monto) > 0 && parseFloat(liquidForm.monto) < saldoCapitalPendiente && (
                  <div className="flex justify-between border-t pt-2 bg-red-50 rounded-lg px-2 py-1 -mx-1">
                    <span className="text-red-600 font-bold">⛔ Por debajo del capital</span>
                    <span className="font-bold text-red-600">−{fmt(saldoCapitalPendiente - parseFloat(liquidForm.monto))}</span>
                  </div>
                )}
              </div>

              {liquidError && <p className="text-red-500 text-sm bg-red-50 rounded-lg px-3 py-2">{liquidError}</p>}

              {/* Valor acordado */}
              <div>
                <label className="text-xs font-semibold text-gray-600 block mb-1">
                  Valor acordado con el cliente <span className="text-red-500">*</span>
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 font-semibold text-sm">$</span>
                  <input
                    type="text" inputMode="numeric" placeholder="0"
                    className="w-full border-2 rounded-xl pl-7 pr-4 py-3 text-lg font-bold focus:outline-none focus:border-emerald-500"
                    value={liquidForm.monto ? Number(liquidForm.monto).toLocaleString('es-CO') : ''}
                    onChange={e => {
                      const raw = e.target.value.replace(/\./g,'').replace(/,/g,'.').replace(/[^\d]/g,'')
                      setLiquidForm(f => ({ ...f, monto: raw }))
                    }} />
                </div>
                {liquidForm.monto && <p className="text-xs text-gray-400 mt-1">{fmt(parseFloat(liquidForm.monto) || 0)}</p>}
                <button
                  onClick={() => setLiquidForm(f => ({ ...f, monto: String(Math.round(saldoPendiente)) }))}
                  className="text-xs text-emerald-600 hover:underline mt-1">
                  Usar saldo completo ({fmt(saldoPendiente)})
                </button>
              </div>

              {/* Método */}
              <div>
                <label className="text-xs font-semibold text-gray-600 block mb-1">Método de pago</label>
                <select className="w-full border rounded-xl px-3 py-2 text-sm"
                  value={liquidForm.metodo}
                  onChange={e => setLiquidForm(f => ({ ...f, metodo: e.target.value }))}>
                  {['efectivo','transferencia','nequi','daviplata','otro'].map(m =>
                    <option key={m} value={m}>{m}</option>)}
                </select>
              </div>

              {/* Fecha */}
              <div>
                <label className="text-xs font-semibold text-gray-600 block mb-1">Fecha (opcional)</label>
                <input type="date"
                  className="w-full border rounded-xl px-3 py-2 text-sm"
                  value={liquidForm.fecha}
                  onChange={e => setLiquidForm(f => ({ ...f, fecha: e.target.value }))} />
              </div>

              {/* Interés adicional (solo inversiones internas) */}
              {data.empresa_id && (
                <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3 space-y-2">
                  <p className="text-xs font-bold text-emerald-700 uppercase tracking-wide">📈 Ganancia de esta inversión</p>
                  <p className="text-xs text-emerald-600">El interés que registres aquí se contabilizará como ganancia de la empresa. No se abona a ningún otro crédito.</p>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-emerald-400 font-semibold text-sm">$</span>
                    <input
                      type="text" inputMode="numeric" placeholder="0"
                      className="w-full border-2 border-emerald-300 rounded-xl pl-7 pr-4 py-2.5 text-base font-bold focus:outline-none focus:border-emerald-500"
                      value={liquidForm.monto_interes ? Number(liquidForm.monto_interes).toLocaleString('es-CO') : ''}
                      onChange={e => {
                        const raw = e.target.value.replace(/\./g,'').replace(/,/g,'.').replace(/[^\d]/g,'')
                        setLiquidForm(f => ({ ...f, monto_interes: raw }))
                      }} />
                  </div>
                  {liquidForm.monto_interes > 0 && (
                    <p className="text-xs text-emerald-500">
                      Total a recibir: <strong>{fmt((parseFloat(liquidForm.monto)||0) + (parseFloat(liquidForm.monto_interes)||0))}</strong>
                      {' '}({fmt(parseFloat(liquidForm.monto)||0)} capital + {fmt(parseFloat(liquidForm.monto_interes)||0)} ganancia)
                    </p>
                  )}
                </div>
              )}

              {/* Notas */}
              <div>
                <label className="text-xs font-semibold text-gray-600 block mb-1">Notas del acuerdo</label>
                <input type="text" placeholder="Ej: Acuerdo verbal del 4 de junio..."
                  className="w-full border rounded-xl px-3 py-2 text-sm"
                  value={liquidForm.notas}
                  onChange={e => setLiquidForm(f => ({ ...f, notas: e.target.value }))} />
              </div>

              {/* Advertencia */}
              <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-700">
                ⚠️ Esta acción cierra el crédito y marca <strong>todas las cuotas pendientes como pagadas</strong>. No se puede deshacer.
              </div>

              {/* Botones */}
              <div className="flex gap-3">
                <button onClick={() => setModalLiquidar(false)}
                  className="flex-1 border rounded-xl py-2.5 text-sm text-gray-600 hover:bg-gray-50">
                  Cancelar
                </button>
                <button onClick={confirmarLiquidacion} disabled={liquidando}
                  className="flex-1 bg-emerald-600 text-white rounded-xl py-2.5 text-sm font-bold hover:bg-emerald-700 disabled:opacity-50">
                  {liquidando ? 'Procesando...' : '✅ Confirmar liquidación'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal edición */}
      {editModal && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl p-6 w-full max-w-lg shadow-2xl max-h-[90vh] overflow-y-auto">
            <h3 className="text-lg font-bold mb-1">Editar préstamo</h3>
            <p className="text-xs text-amber-600 bg-amber-50 rounded p-2 mb-4">
              ⚠️ Las cuotas se regenerarán completamente con los nuevos valores.
            </p>
            {saveError && <p className="text-red-500 text-sm mb-3">{saveError}</p>}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-medium text-gray-600">Capital</label>
                <input type="number" className="mt-1 w-full border rounded-lg px-3 py-2 text-sm"
                  value={form.monto_capital} onChange={e=>set('monto_capital',e.target.value)} />
              </div>
              <div>
                <label className="text-xs font-medium text-gray-600">Cuota inicial</label>
                <input type="number" className="mt-1 w-full border rounded-lg px-3 py-2 text-sm"
                  value={form.cuota_inicial} onChange={e=>set('cuota_inicial',e.target.value)} />
              </div>
              <div>
                <label className="text-xs font-medium text-gray-600">Tasa (%)</label>
                <input type="number" step="0.01" className="mt-1 w-full border rounded-lg px-3 py-2 text-sm"
                  value={form.tasa_interes} onChange={e=>set('tasa_interes',e.target.value)} />
              </div>
              <div>
                <label className="text-xs font-medium text-gray-600">Período tasa</label>
                <div className="mt-1 w-full border rounded-lg px-3 py-2 text-sm bg-gray-50 text-gray-500 select-none">
                  Mensual
                </div>
              </div>
              <div>
                <label className="text-xs font-medium text-gray-600">N° cuotas</label>
                <input type="number" min="1" className="mt-1 w-full border rounded-lg px-3 py-2 text-sm"
                  value={form.num_cuotas} onChange={e=>set('num_cuotas',e.target.value)} />
              </div>
              <div>
                <label className="text-xs font-medium text-gray-600">Frecuencia cobro</label>
                <select className="mt-1 w-full border rounded-lg px-3 py-2 text-sm"
                  value={form.frecuencia_cobro} onChange={e=>set('frecuencia_cobro',e.target.value)}>
                  {['diario','semanal','quincenal','mensual'].map(p=>
                    <option key={p} value={p}>{p}</option>)}
                </select>
              </div>
              <div>
                <label className="text-xs font-medium text-gray-600">Método</label>
                <select className="mt-1 w-full border rounded-lg px-3 py-2 text-sm"
                  value={form.metodo_calculo} onChange={e=>set('metodo_calculo',e.target.value)}>
                  <option value="plano">Interés plano</option>
                  <option value="frances">Sistema francés</option>
                </select>
              </div>
              <div>
                <label className="text-xs font-medium text-gray-600">Fecha primer pago</label>
                <input type="date" className="mt-1 w-full border rounded-lg px-3 py-2 text-sm"
                  value={form.fecha_primer_pago} onChange={e=>set('fecha_primer_pago',e.target.value)} />
              </div>
              <div className="col-span-2">
                <label className="text-xs font-medium text-gray-600">Descripción del bien</label>
                <input type="text" className="mt-1 w-full border rounded-lg px-3 py-2 text-sm"
                  value={form.descripcion_bien} onChange={e=>set('descripcion_bien',e.target.value)} />
              </div>
              <div className="col-span-2">
                <label className="text-xs font-medium text-gray-600">Notas</label>
                <textarea rows={2} className="mt-1 w-full border rounded-lg px-3 py-2 text-sm"
                  value={form.notas} onChange={e=>set('notas',e.target.value)} />
              </div>
            </div>

            <div className="flex gap-3 mt-4">
              <button onClick={() => { setEditModal(false); setSaveError('') }}
                className="flex-1 border rounded-lg py-2 text-sm text-gray-600 hover:bg-gray-50">
                Cancelar
              </button>
              <button onClick={guardarEdicion} disabled={saving}
                className="flex-1 bg-yellow-500 text-white rounded-lg py-2 text-sm font-medium hover:bg-yellow-600 disabled:opacity-50">
                {saving ? 'Guardando...' : '✏️ Guardar y recalcular cuotas'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
