'use client'
// ─────────────────────────────────────────────────────────────────────────────
// BannerEntorno — aviso grande y permanente cuando la app corre en el ENTORNO
// DE PRUEBAS. En producción no muestra nada.
//
// Se muestra si se cumple cualquiera de estas condiciones:
//   1. NEXT_PUBLIC_ENTORNO = 'pruebas'        (.env.local de Programa_Creditos-test)
//   2. NEXT_PUBLIC_VERCEL_ENV = 'preview'     (despliegue Preview de Vercel, rama staging)
//   3. GET /api/entorno dice entorno 'pruebas' o base de datos 'prueba'
//
// Si el entorno es de pruebas pero la base conectada es la de PRODUCCIÓN, el aviso
// pasa a rojo: significa que las variables de entorno están mal configuradas.
// Ver Creditod/Ambiente de Prueba.md
// ─────────────────────────────────────────────────────────────────────────────
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'

const RUTAS_PUBLICAS = ['/login', '/estado', '/registro', '/autoregistro']

const PRUEBAS_POR_BUILD =
  process.env.NEXT_PUBLIC_ENTORNO === 'pruebas' ||
  process.env.NEXT_PUBLIC_VERCEL_ENV === 'preview'

export default function BannerEntorno() {
  const [info, setInfo] = useState(null)
  const pathname = usePathname() || ''
  const esPublica = RUTAS_PUBLICAS.some(r => pathname.startsWith(r))

  useEffect(() => {
    fetch('/api/entorno', { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then(setInfo)
      .catch(() => setInfo(null))
  }, [])

  const esPruebas = PRUEBAS_POR_BUILD || info?.entorno === 'pruebas' || info?.baseDatos === 'prueba'
  if (!esPruebas) return null

  const alarma = info?.baseDatos === 'produccion'
  const textoBase =
    info?.baseDatos === 'prueba'     ? 'Base de datos: PRUEBA (copia de producción)' :
    info?.baseDatos === 'produccion' ? '⚠ CONECTADO A LA BASE DE PRODUCCIÓN — revise las variables de entorno' :
    info                             ? 'Base de datos: sin identificar' :
                                       'Verificando base de datos…'

  const franjas = alarma
    ? 'repeating-linear-gradient(135deg,#b91c1c 0 22px,#7f1d1d 22px 44px)'
    : 'repeating-linear-gradient(135deg,#facc15 0 22px,#111827 22px 44px)'

  return (
    <>
      {/* Franja superior grande */}
      <div role="alert" aria-live="polite" style={{ backgroundImage: franjas }} className="w-full p-1.5">
        <div className={`${alarma ? 'bg-red-700 text-white' : 'bg-yellow-300 text-gray-900'}
                         rounded-md px-4 py-2.5 flex flex-col sm:flex-row items-center justify-center gap-x-6 gap-y-1 text-center shadow-lg`}>
          <span className="text-base sm:text-xl font-black tracking-wide uppercase">
            🧪 Aplicación en entorno de pruebas
          </span>
          <span className="text-xs sm:text-sm font-bold uppercase tracking-wider">
            Modo de pruebas de código · los cambios aquí no afectan la operación real
          </span>
          <span className={`text-xs font-semibold px-2 py-0.5 rounded
                           ${alarma ? 'bg-white text-red-700' : 'bg-gray-900 text-yellow-300'}`}>
            {textoBase}
          </span>
          {/* Acceso al botón de actualización (solo dentro de la app, nunca si está conectado a producción) */}
          {!alarma && !esPublica && (
            <Link href="/actualizar-prueba"
              className="text-xs font-bold px-3 py-1 rounded-lg bg-gray-900 text-white hover:bg-gray-700 whitespace-nowrap">
              🔄 Actualizar desde producción
            </Link>
          )}
        </div>
      </div>

      {/* Cinta fija en la esquina: siempre visible aunque se haga scroll */}
      <div aria-hidden="true"
        className="pointer-events-none fixed bottom-0 right-0 z-[70] w-40 h-40 overflow-hidden">
        <div className={`absolute bottom-7 -right-12 w-56 rotate-[-45deg] text-center py-1.5
                         text-xs font-black tracking-[0.2em] shadow-xl border-y-2
                         ${alarma ? 'bg-red-700 text-white border-white' : 'bg-yellow-300 text-gray-900 border-gray-900'}`}>
          PRUEBAS
        </div>
      </div>
    </>
  )
}
