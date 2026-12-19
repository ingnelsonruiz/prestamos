import './globals.css'
import LayoutWrapper from '@/components/LayoutWrapper'
import BannerEntorno from '@/components/BannerEntorno'

// Entorno de pruebas: .env.local con NEXT_PUBLIC_ENTORNO=pruebas, o despliegue Preview de Vercel.
const ES_PRUEBAS = process.env.NEXT_PUBLIC_ENTORNO === 'pruebas' || process.env.VERCEL_ENV === 'preview'

export const metadata = {
  title: ES_PRUEBAS ? '🧪 PRUEBAS · Inversiones Hnos Liñan' : 'Inversiones Hnos Liñan',
  description: 'Gestión de préstamos, carteras mixtas y empeños',
}

export default function RootLayout({ children }) {
  return (
    <html lang="es" suppressHydrationWarning>
      <body className="bg-gray-50 text-gray-900" suppressHydrationWarning>
        <BannerEntorno />
        <LayoutWrapper>{children}</LayoutWrapper>
      </body>
    </html>
  )
}
