// /api/sincronizar-produccion — SOLO ENTORNO DE PRUEBAS, SOLO ADMINISTRADORES.
//   GET  → estado: conteos de producción y prueba, última actualización, si se puede ejecutar.
//   POST → { confirmacion: 'ACTUALIZAR' } borra los datos de PRUEBA y copia los de producción.
// Toda la lógica y las protecciones están en lib/sincronizacionProduccion.js.
// Ver Creditod/Ambiente de Prueba.md
import { NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { verificarToken, COOKIE } from '@/lib/auth'
import {
  esEntornoPruebas, estadoSincronizacion, sincronizarDesdeProduccion,
} from '@/lib/sincronizacionProduccion'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

async function usuarioAdmin() {
  const token = (await cookies()).get(COOKIE)?.value
  const payload = token ? await verificarToken(token) : null
  if (!payload) return { error: NextResponse.json({ error: 'Sesión no válida' }, { status: 401 }) }
  if (payload.rol !== 'admin')
    return { error: NextResponse.json({ error: 'Solo un administrador puede actualizar la base de prueba' }, { status: 403 }) }
  return { usuario: { id: payload.id, nombre: payload.nombre } }
}

export async function GET() {
  // En producción esta ruta no existe para nadie.
  if (!esEntornoPruebas()) return NextResponse.json({ error: 'No disponible' }, { status: 404 })
  const { error } = await usuarioAdmin()
  if (error) return error
  try {
    return NextResponse.json(await estadoSincronizacion(), { headers: { 'Cache-Control': 'no-store' } })
  } catch (e) {
    return NextResponse.json({ error: e.message }, { status: 500 })
  }
}

export async function POST(request) {
  if (!esEntornoPruebas()) return NextResponse.json({ error: 'No disponible' }, { status: 404 })
  const { usuario, error } = await usuarioAdmin()
  if (error) return error

  const body = await request.json().catch(() => ({}))
  if (body?.confirmacion !== 'ACTUALIZAR')
    return NextResponse.json({ error: 'Escriba ACTUALIZAR para confirmar' }, { status: 400 })

  try {
    return NextResponse.json(await sincronizarDesdeProduccion({ usuario }))
  } catch (e) {
    return NextResponse.json({ error: e.message }, { status: e.status || 500 })
  }
}
