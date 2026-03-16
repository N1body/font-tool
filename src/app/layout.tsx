import type { Metadata } from 'next'
import './globals.css'

export const metadata: Metadata = {
  title: '字体工具 - Font Tool',
  description: '在线字体压缩、格式转换与 Descent 同步工具',
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="zh-CN">
      <body className="min-h-screen antialiased">
        <header className="bg-white border-b border-gray-200 shadow-sm">
          <div className="max-w-4xl mx-auto px-4 py-4">
            <h1 className="text-2xl font-bold text-gray-900">字体工具</h1>
            <p className="text-sm text-gray-500 mt-1">
              在线字体压缩转换 / Descent 同步
            </p>
          </div>
        </header>
        <main className="max-w-4xl mx-auto px-4 py-6">{children}</main>
      </body>
    </html>
  )
}
