// GET /api/entorno — PÚBLICO (sin sesión). Indica si la app corre en el entorno de
// pruebas y a qué base de datos está conectada. No devuelve credenciales ni el ref.
// Lo usa components/BannerEntorno.jsx. Ver Creditod/Ambiente de Prueba.md
import { NextResponse } from 'next/server'

export const dynamic = 'force-dynamic'

const REF_PRODUCCION = 'fecnicckenqlmpqefkth' // HERMANOS_LIÑAN
const REF_PRUEBA     = 'wlmaisylyfcllkwbuasp' // HERMANOS_LIÑAN_TEST

export function GET() {
  const usuario = process.env.DB_USER || ''
  const baseDatos =
    usuario.endsWith('.' + REF_PRUEBA)     ? 'prueba' :
    usuario.endsWith('.' + REF_PRODUCCION) ? 'produccion' :
                                             'desconocida'

  const entorno =
    process.env.NEXT_PUBLIC_ENTORNO === 'pruebas' || process.env.VERCEL_ENV === 'preview'
      ? 'pruebas'
      : 'produccion'

  return NextResponse.json({ entorno, baseDatos }, { headers: { 'Cache-Control': 'no-store' } })
}
