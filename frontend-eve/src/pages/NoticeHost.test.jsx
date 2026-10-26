import { describe, it, expect, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'

// createPortal no funciona al armar el HTML en el servidor: se pinta en el lugar
vi.mock('react-dom', async (original) => ({ ...(await original()), createPortal: (node) => node }))
vi.stubGlobal('document', { body: {} })
const { NoticeDialog } = await import('./NoticeHost.jsx')

const html = (notice) => renderToStaticMarkup(<NoticeDialog notice={notice} onClose={() => {}} />)

describe('la ventana de aviso', () => {
  it('un error: título, por qué, icono rojo y «Entendido»', () => {
    const out = html({ tone: 'error', title: 'No se pudo exportar', message: 'Revisa tu conexión e inténtalo de nuevo.' })
    expect(out).toContain('role="alertdialog"')
    expect(out).toContain('No se pudo exportar')
    expect(out).toContain('Revisa tu conexión e inténtalo de nuevo.')
    expect(out).toContain('text-red-600')
    expect(out).toMatch(/<button[^>]*>Entendido<\/button>/)
  })

  it('«Listo» en verde, «no hay nada» en gris; sin texto de más si no hay detalle', () => {
    expect(html({ tone: 'success', title: 'Listo', message: 'Se aplicaron 3 corrección(es).' })).toContain('text-green-600')
    const info = html({ tone: 'info', title: 'No hay nada cargado todavía para exportar', message: '' })
    expect(info).toContain('text-gray-500')
    expect(info).toContain('role="dialog"')
    expect(info).not.toContain('aria-describedby')
  })
})
