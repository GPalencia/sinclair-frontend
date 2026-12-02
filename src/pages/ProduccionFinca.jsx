// src/pages/ProduccionFinca.jsx
import { useState, useEffect } from 'react'
import { ClipboardList, FileDown, Layers, Pencil, RefreshCcw, Save, Search, Trash2, Warehouse } from 'lucide-react'
import KpiPersonalCosecha from '../components/KpiPersonalCosecha'
import { useApi } from '../hooks/useApi'
import { useToast } from '../hooks/useToast'
import { useAuth } from '../context/AuthContext'
import CatalogosProduccion from '../components/CatalogosProduccion'
import CiclosProduccion from '../components/CiclosProduccion'
import { exportarExcel } from '../utils/exportExcel'
import { fechaCorta, hoyLocal, fechaInput } from '../utils/fecha'
import { calcularEmpaque } from '../utils/empaque'

// Vista previa de lo que se calcula solo (rendimiento y cajas) mientras se llena el formulario
function PreviaEmpaque({ pesoNeto, cestas, rendManual, variedad }) {
  const e = calcularEmpaque({ pesoNeto, cestas, rendManual, variedad })
  if (e.rendimiento == null) return null
  const Item = ({ k, v }) => v == null ? null : (
    <div><div style={{ fontSize: '.65rem', color: 'var(--muted)', textTransform: 'uppercase' }}>{k}</div><b style={{ fontVariantNumeric: 'tabular-nums' }}>{v}</b></div>
  )
  return (
    <div style={{ display: 'flex', gap: '1.25rem', flexWrap: 'wrap', background: 'var(--verde-light)', borderRadius: 10, padding: '.65rem .9rem' }}>
      <Item k="Peso x cesta" v={e.pesoXCesta} />
      <Item k="Rend." v={e.rendimiento} />
      <Item k="Cajas 7kg" v={e.cajas7kg} />
      <Item k="Cajas 4kg" v={e.cajas4kg} />
      <Item k="Cajas 5kg" v={e.cajas5kg} />
    </div>
  )
}

function hoy() { return hoyLocal() }

const FORM_VACIO = {
  loteCosecha: '', fecha: hoy(), jornales: '', caporales: '', cestas: '', totalKilos: '', rendAproximado: '',
  cultivo: '', tamano: '', empaque: '', presentacionKg: '',
}

const COLOR_ESTADO = {
  'Sin iniciar':        'badge-gray',
  'Calentamiento':      'badge-yellow',
  'Ascenso':            'badge-blue',
  'Pico de Producción': 'badge-green',
  'Declive':            'badge-red',
}

const FINCAS = ['7 de Mayo', 'San Juan', 'La Canoa', 'Ojo de Agua', 'El Vado', 'Palmerola', 'Invernadero-Tomasito', 'Invernadero-Los Cocos']
const TAMANOS = ['Pequeña', 'Mediana', 'Grande']

// ── Modal genérico ─────────────────────────────────────
function Modal({ titulo, onClose, children }) {
  return (
    <div
      onClick={e => e.target === e.currentTarget && onClose()}
      style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.75)', zIndex: 100, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}
    >
      <div style={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 14, padding: '1.75rem', width: '100%', maxWidth: 460, maxHeight: 'calc(100dvh - 2rem)', overflowY: 'auto', animation: 'fadeUp .25s ease' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '.75rem', marginBottom: '1.25rem' }}>
          <h3 style={{ fontSize: '1rem', fontWeight: 700 }}>{titulo}</h3>
          <button className="btn-ghost" onClick={onClose} style={{ fontSize: '1.1rem', padding: '.3rem .6rem' }}>×</button>
        </div>
        {children}
      </div>
    </div>
  )
}

// Columnas de cajas ocultas en el historial por ahora (en el Excel sí salen). Poner true para mostrarlas.
const MOSTRAR_CAJAS = false
// Cultivo y Tamaño (Invernadero) también ocultos en el historial; en el Excel sí salen.
const MOSTRAR_CULTIVO = false

const ORIGEN_REND = { calculado: 'Peso', empaque: 'Empaque', manual: 'Manual' }

// Presentación de las cajas del empaque. '' = 7 kg. Si un día se empacó en dos
// presentaciones (cargado por seed) viene un promedio, ej. 5.6, y se muestra como "Mixto".
function SelectPresentacion({ value, onChange }) {
  const v = value === '' || value == null ? '' : String(value)
  const mixto = v !== '' && !['7', '5', '4'].includes(v)
  return (
    <select className="inp" value={v === '7' ? '' : v} onChange={e => onChange(e.target.value)}>
      <option value="">7 kg</option>
      <option value="5">5 kg</option>
      <option value="4">4 kg</option>
      {mixto && <option value={v}>Mixto ({Number(v).toFixed(1)} kg prom.)</option>}
    </select>
  )
}

// Fila en rojo suave: anduvo más personal del que pedía lo cosechado
const excesoPersonal = (r) => {
  const real = r.calculado?.totalPersonal, proy = r.calculado?.personalProyectado
  return real != null && proy != null && real > proy
}

export default function ProduccionFinca() {
  const api        = useApi()
  const { toast }  = useToast()
  const { usuario } = useAuth()

  const [tab, setTab] = useState('registrar') // 'registrar' | 'historial' | 'ciclos' | 'catalogos'

  // Catálogos
  const [lotes, setLotes]           = useState([])   // solo ciclos activos (para registrar)
  const [lotesTodos, setLotesTodos] = useState([])   // todos los ciclos, también cerrados (filtro del historial)
  const [cargandoLotes, setCL]      = useState(true)
  const [cultivos, setCultivos]     = useState([])

  // Formulario de registro
  const [form, setForm]             = useState(FORM_VACIO)
  const [guardando, setGuardando]   = useState(false)

  // Historial
  const [desde, setDesde]           = useState(hoy())
  const [hasta, setHasta]           = useState(hoy())
  const [loteFiltro, setLoteFiltro] = useState('')
  const [fincaFiltro, setFincaFiltro] = useState('')
  const [registros, setReg]         = useState([])
  const [cargandoHist, setCH]       = useState(false)
  const [buscado, setBuscado]       = useState(false)

  // Modal de edición (para completar Cestas/Kilos/Rendimiento después)
  const [modalEditar, setModalEditar] = useState(null)
  const [formEditar, setFormEditar]   = useState(null)
  const [guardandoEditar, setGE]      = useState(false)

  useEffect(() => { cargarLotes(); cargarCultivos() }, [])
  useEffect(() => { if (tab === 'historial' && !buscado) buscarHistorial() }, [tab])

  async function cargarLotes() {
    setCL(true)
    try {
      const res = await api.get('/produccion-finca/lotes?todas=1')
      if (res?.ok) {
        setLotesTodos(res.data)
        setLotes(res.data.filter(l => l.activo))
      }
    } finally {
      setCL(false)
    }
  }

  async function cargarCultivos() {
    const res = await api.get('/produccion-finca/cultivos')
    if (res?.ok) setCultivos(res.data)
  }

  function set(campo, valor) {
    setForm(prev => ({ ...prev, [campo]: valor }))
  }

  async function guardar() {
    if (!form.loteCosecha)            return toast('Selecciona el lote', 'error')
    setGuardando(true)
    try {
      const res = await api.post('/produccion-finca/registros', {
        loteCosecha: form.loteCosecha,
        fecha: form.fecha,
        jornales: form.jornales === '' ? null : Number(form.jornales),
        caporales: Number(form.caporales || 0),
        cestas: form.cestas === '' ? null : Number(form.cestas),
        totalKilos: form.totalKilos === '' ? null : Number(form.totalKilos),
        // Con peso neto el rendimiento se calcula solo; el manual solo vale si no hay peso
        rendAproximado: null,
        cultivo: form.cultivo || null,
        tamano: form.tamano,
        empaque: form.empaque === '' ? null : Number(form.empaque),
        presentacionKg: form.presentacionKg === '' ? null : Number(form.presentacionKg),
      })
      if (!res?.ok) return toast(res?.mensaje || 'Error al guardar', 'error')
      toast('Cosecha registrada', 'ok')
      setForm(prev => ({ ...FORM_VACIO, loteCosecha: prev.loteCosecha, fecha: prev.fecha, cultivo: prev.cultivo }))
      setBuscado(false)
    } finally {
      setGuardando(false)
    }
  }

  function abrirEditar(r) {
    setFormEditar({
      fecha: fechaInput(r.fecha),
      cestas: r.cestas ?? '', totalKilos: r.totalKilos ?? '', rendAproximado: r.rendAproximado ?? '',
      jornales: r.jornales ?? '', caporales: r.caporales ?? '',
      cultivo: r.cultivo?._id || '', tamano: r.tamano || '', empaque: r.empaque ?? '', presentacionKg: r.presentacionKg ?? '',
    })
    setModalEditar(r)
  }

  async function guardarEdicion() {
    setGE(true)
    try {
      if (!formEditar.fecha) { toast('La fecha es obligatoria', 'error'); return }
      const res = await api.put(`/produccion-finca/registros/${modalEditar._id}`, {
        fecha: formEditar.fecha,
        jornales: formEditar.jornales === '' ? null : Number(formEditar.jornales),
        caporales: Number(formEditar.caporales || 0),
        cestas: formEditar.cestas === '' ? null : Number(formEditar.cestas),
        totalKilos: formEditar.totalKilos === '' ? null : Number(formEditar.totalKilos),
        ...(formEditar.totalKilos !== '' ? { rendAproximado: null } : {}),
        cultivo: formEditar.cultivo || null,
        tamano: formEditar.tamano,
        empaque: formEditar.empaque === '' ? null : Number(formEditar.empaque),
        presentacionKg: formEditar.presentacionKg === '' ? null : Number(formEditar.presentacionKg),
      })
      if (!res?.ok) return toast(res?.mensaje || 'Error al actualizar', 'error')
      toast('Registro actualizado', 'ok')
      setModalEditar(null)
      buscarHistorial()
    } finally {
      setGE(false)
    }
  }

  async function eliminarRegistro(r) {
    const nombreLote = `${r.loteCosecha?.finca} Lote ${r.loteCosecha?.lote}`
    const fechaTxt = fechaCorta(r.fecha)
    if (!window.confirm(`¿Eliminar el registro de ${nombreLote} del ${fechaTxt}? Esta acción no se puede deshacer.`)) return
    const res = await api.del(`/produccion-finca/registros/${r._id}`)
    if (!res?.ok) return toast(res?.mensaje || 'Error al eliminar', 'error')
    toast('Registro eliminado', 'ok')
    buscarHistorial()
  }

  // Al elegir un ciclo en el filtro, las fechas se ajustan a ese ciclo
  // (desde su calentamiento hasta su cierre, o hasta hoy si sigue activo)
  function elegirCicloFiltro(id) {
    setLoteFiltro(id)
    const l = lotesTodos.find(x => x._id === id)
    if (!l) return
    setDesde(fechaInput(l.fechaCalentamiento))
    setHasta(l.fechaCierre ? fechaInput(l.fechaCierre) : hoy())
  }

  async function buscarHistorial() {
    setCH(true)
    setBuscado(false)
    try {
      const params = new URLSearchParams({ desde, hasta, limite: 300 })
      if (loteFiltro) params.set('loteCosecha', loteFiltro)
      const res = await api.get(`/produccion-finca/registros?${params.toString()}`)
      if (!res?.ok) return toast(res?.mensaje || 'Error', 'error')
      setReg(res.data)
      setBuscado(true)
      if (!res.data.length) toast('Sin registros en ese período', 'info')
    } finally {
      setCH(false)
    }
  }

  function exportarHistorial() {
    const filas = registrosFiltrados.map(r => ({
      Fecha: fechaCorta(r.fecha),
      Finca: r.loteCosecha?.finca ?? '',
      Lote: r.loteCosecha?.lote ?? '',
      Cultivo: r.cultivo?.nombre ?? '',
      Tamaño: r.tamano || '',
      'Personal Laborado': r.calculado?.totalPersonal ?? '',
      Cestas: r.cestas ?? '',
      'Peso Neto (3 cestas)': r.totalKilos ?? '',
      'Peso x Cesta': r.calculado?.pesoXCesta ?? '',
      'Rend. Aproximado': r.calculado?.rendimiento ?? '',
      'Origen Rend.': ORIGEN_REND[r.calculado?.rendOrigen] || '',
      'Cajas 7KG': r.calculado?.cajas7kg ?? '',
      'Cajas 4KG': r.calculado?.cajas4kg ?? '',
      'Cajas 5KG': r.calculado?.cajas5kg ?? '',
      Empaque: r.empaque ?? '',
      'Presentación (kg)': r.empaque != null ? (r.presentacionKg || 7) : '',
      'Empaque eq. 7kg': r.calculado?.empaque7kg ?? '',
      'Cestas/Jornal': r.calculado?.cestasXJornal ?? '',
      'Meta Cestas/Persona': r.calculado?.metaCestasPersona ?? '',
      'Personal Proyectado': r.calculado?.personalProyectado ?? '',
      'Días Cosecha': r.calculado?.diasCosecha ?? '',
      Estado: r.calculado?.pendiente ? 'Pendiente' : (r.calculado?.estadoLote ?? ''),
    }))
    // Fila final: total de cestas y promedios de lo filtrado
    filas.push({
      Fecha: 'TOTALES / PROMEDIOS',
      Finca: 'Cestas y Cajas = total · Personal, Peso, Rend., Cestas/Jornal y Personal Proy. = promedio',
      Lote: '', Cultivo: '', Tamaño: '', 'Personal Laborado': resumen.personalReal ?? '',
      Cestas: resumen.cestas,
      'Peso Neto (3 cestas)': resumen.kilos ?? '',
      'Peso x Cesta': '',
      'Rend. Aproximado': resumen.rend ?? '',
      'Cajas 7KG': resumen.cajas7kg ?? '',
      'Cajas 4KG': resumen.cajas4kg ?? '',
      'Cajas 5KG': resumen.cajas5kg ?? '',
      Empaque: '',
      'Cestas/Jornal': resumen.cestasPorPersona ?? '',
      'Meta Cestas/Persona': '',
      'Personal Proyectado': resumen.personalProyectado ?? '', 'Días Cosecha': '', Estado: '',
    })
    exportarExcel(filas, `Historial_Cosecha_${desde}_a_${hasta}`)
  }

  const registrosFiltrados = fincaFiltro
    ? registros.filter(r => r.loteCosecha?.finca?.trim().toLowerCase() === fincaFiltro.trim().toLowerCase())
    : registros

  // Totales y promedios de lo filtrado. Los registros sin dato (pendientes) no cuentan
  // en los promedios, para no bajarlos con ceros que no existen.
  const valores = (fn) => registrosFiltrados.map(fn).filter(v => typeof v === 'number' && Number.isFinite(v))
  const suma = (arr) => arr.length ? Math.round(arr.reduce((a, b) => a + b, 0) * 100) / 100 : null
  const promedio = (arr) => arr.length ? Math.round((arr.reduce((a, b) => a + b, 0) / arr.length) * 100) / 100 : null
  const resumen = {
    cestas: valores(r => r.cestas).reduce((a, b) => a + b, 0),
    kilos: promedio(valores(r => r.totalKilos)),
    rend: promedio(valores(r => r.calculado?.rendimiento)),
    cajas7kg: suma(valores(r => r.calculado?.cajas7kg)),
    cajas4kg: suma(valores(r => r.calculado?.cajas4kg)),
    cajas5kg: suma(valores(r => r.calculado?.cajas5kg)),
    cestasPorPersona: promedio(valores(r => r.calculado?.cestasXJornal)),
    personalProyectado: promedio(valores(r => r.calculado?.personalProyectado)),
    personalReal: promedio(valores(r => r.calculado?.totalPersonal)),
  }
  const fmtNum = (n) => n == null ? '—' : n.toLocaleString('es-HN', { maximumFractionDigits: 2 })

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>

      {/* Título */}
      <div className="fade-up">
        <h1 style={{ fontSize: '1.4rem', fontWeight: 700, marginBottom: '.25rem' }}>Producción Finca</h1>
        <p style={{ color: 'var(--muted)', fontSize: '.88rem' }}>Registro y análisis de cosecha por lote</p>
      </div>

      {/* Tabs */}
      <div className="fade-up" style={{ display: 'flex', gap: '.5rem', borderBottom: '1px solid var(--border)', flexWrap: 'wrap' }}>
        {[['registrar', 'Registrar Cosecha', ClipboardList], ['historial', 'Historial', Search], ['ciclos', 'Ciclos', RefreshCcw], ['catalogos', 'Catálogos', Layers]].map(([key, label, Icon]) => (
          <button key={key} type="button" onClick={() => setTab(key)}
            style={{
              display: 'flex', alignItems: 'center', gap: '.4rem',
              padding: '.65rem 1rem', border: 'none', background: 'none', cursor: 'pointer',
              fontSize: '.85rem', fontWeight: tab === key ? 700 : 400,
              color: tab === key ? 'var(--verde)' : 'var(--muted)',
              borderBottom: tab === key ? '2px solid var(--verde)' : '2px solid transparent',
              marginBottom: '-1px', transition: 'all .15s',
            }}>
            <Icon size={15} /> {label}
          </button>
        ))}
      </div>

      {/* ── Registrar ── */}
      {tab === 'registrar' && (
        <div className="card fade-up">
          {cargandoLotes ? (
            <div style={{ padding: '2rem', textAlign: 'center' }}><span className="spinner" /></div>
          ) : (
            <div className="form-centro" style={{ display: 'flex', flexDirection: 'column', gap: '1rem', maxWidth: 720 }}>
              <div>
                <label className="lbl">Lote *</label>
                <select className="inp" value={form.loteCosecha} onChange={e => set('loteCosecha', e.target.value)}>
                  <option value="">Selecciona...</option>
                  {lotes.map(l => (
                    <option key={l._id} value={l._id}>{l.finca} — Lote {l.lote} ({l.variedad || 's/variedad'}) · ciclo desde {fechaCorta(l.fechaCalentamiento)}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="lbl">Fecha</label>
                <input className="inp" type="date" value={form.fecha} onChange={e => set('fecha', e.target.value)} />
              </div>

              <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap' }}>
                <div style={{ flex: 1, minWidth: 140 }}>
                  <label className="lbl">Jornales</label>
                  <input className="inp" type="number" min="0" value={form.jornales} onChange={e => set('jornales', e.target.value)} />
                </div>
                <div style={{ flex: 1, minWidth: 140 }}>
                  <label className="lbl">Caporales</label>
                  <input className="inp" type="number" min="0" value={form.caporales} onChange={e => set('caporales', e.target.value)} />
                </div>
              </div>

              <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap' }}>
                <div style={{ flex: 1, minWidth: 140 }}>
                  <label className="lbl">Cestas</label>
                  <input className="inp" type="number" min="0" value={form.cestas} onChange={e => set('cestas', e.target.value)} />
                </div>
                <div style={{ flex: 1, minWidth: 140 }}>
                  <label className="lbl">Peso Neto (3 cestas)</label>
                  <input className="inp" type="number" step="0.01" min="0" value={form.totalKilos} onChange={e => set('totalKilos', e.target.value)} />
                </div>
              </div>
              <PreviaEmpaque pesoNeto={form.totalKilos} cestas={form.cestas}
                variedad={lotes.find(l => l._id === form.loteCosecha)?.variedad} />

              {/* Para remisiones de Invernadero (Willy) — opcionales, no aplican a okra */}
              <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap' }}>
                <div style={{ flex: 1, minWidth: 180 }}>
                  <label className="lbl">Cultivo</label>
                  <select className="inp" value={form.cultivo} onChange={e => set('cultivo', e.target.value)}>
                    <option value="">Sin especificar</option>
                    {cultivos.map(c => (
                      <option key={c._id} value={c._id}>{c.nombre}</option>
                    ))}
                  </select>
                </div>
                <div style={{ flex: 1, minWidth: 140 }}>
                  <label className="lbl">Tamaño</label>
                  <select className="inp" value={form.tamano} onChange={e => set('tamano', e.target.value)}>
                    <option value="">Sin especificar</option>
                    {TAMANOS.map(t => (
                      <option key={t} value={t}>{t}</option>
                    ))}
                  </select>
                </div>
                <div style={{ flex: 1, minWidth: 140 }}>
                  <label className="lbl">Empaque</label>
                  <input className="inp" type="number" min="0" value={form.empaque} onChange={e => set('empaque', e.target.value)} />
                </div>
                <div style={{ flex: 1, minWidth: 140 }}>
                  <label className="lbl">Presentación</label>
                  <SelectPresentacion value={form.presentacionKg} onChange={v => set('presentacionKg', v)} />
                </div>
              </div>

              <button className="btn-primary" style={{ justifyContent: 'center', marginTop: '.5rem' }}
                onClick={guardar} disabled={guardando}>
                {guardando ? <span className="spinner" /> : <Save size={15} />} Guardar Cosecha
              </button>
            </div>
          )}
        </div>
      )}

      {/* ── Historial ── */}
      {tab === 'historial' && (
        <>
          <div className="card fade-up">
            <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap', alignItems: 'flex-end' }}>
              <div style={{ flex: 1, minWidth: 140 }}>
                <label className="lbl">Desde</label>
                <input className="inp" type="date" value={desde} onChange={e => setDesde(e.target.value)} />
              </div>
              <div style={{ flex: 1, minWidth: 140 }}>
                <label className="lbl">Hasta</label>
                <input className="inp" type="date" value={hasta} onChange={e => setHasta(e.target.value)} />
              </div>
              <div style={{ flex: 1, minWidth: 160 }}>
                <label className="lbl">Finca</label>
                <select className="inp" value={fincaFiltro} onChange={e => setFincaFiltro(e.target.value)}>
                  <option value="">Todas</option>
                  {FINCAS.map(f => (
                    <option key={f} value={f}>{f}</option>
                  ))}
                </select>
              </div>
              <div style={{ flex: 1, minWidth: 180 }}>
                <label className="lbl">Lote</label>
                <select className="inp" value={loteFiltro} onChange={e => elegirCicloFiltro(e.target.value)}>
                  <option value="">Todos</option>
                  {lotesTodos
                    .filter(l => !fincaFiltro || l.finca?.trim().toLowerCase() === fincaFiltro.trim().toLowerCase())
                    .map(l => (
                      <option key={l._id} value={l._id}>
                        {l.finca} — Lote {l.lote} · {l.activo ? 'ciclo actual' : 'ciclo cerrado'} desde {fechaCorta(l.fechaCalentamiento)}
                      </option>
                    ))}
                </select>
              </div>
              <button className="btn-primary" onClick={buscarHistorial} disabled={cargandoHist}>
                {cargandoHist ? <span className="spinner" /> : <Search size={15} />} Buscar
              </button>
            </div>
          </div>

          {buscado && (
            <div className="card fade-up" style={{ padding: 0, overflow: 'hidden' }}>
              <div style={{ padding: '1rem 1.5rem', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '.75rem' }}>
                <span style={{ fontSize: '.85rem', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: '.6rem', flexWrap: 'wrap' }}>
                  {registrosFiltrados.length} registros encontrados
                  {(() => {
                    const n = registrosFiltrados.filter(excesoPersonal).length
                    return n > 0 && (
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '.35rem', fontWeight: 400, color: 'var(--muted)' }}>
                        <span style={{ width: 12, height: 12, background: '#fdecec', border: '1px solid #f1b8b8', borderRadius: 2 }} />
                        {n} con más personal que el proyectado
                      </span>
                    )
                  })()}
                </span>
                <button className="btn-secondary" onClick={exportarHistorial} disabled={!registrosFiltrados.length}>
                  <FileDown size={15} /> Exportar Excel
                </button>
              </div>
              <div style={{ overflowX: 'auto' }}>
                <table className="tbl">
                  <thead>
                    <tr>
                      <th>Fecha</th><th>Finca / Lote</th>{MOSTRAR_CULTIVO && <><th>Cultivo</th><th>Tamaño</th></>}<th>Personal Laborado</th>
                      <th>Cestas</th><th>Empaque</th><th>Peso Neto</th><th>Peso x Cesta</th><th>Rendimiento</th>
                      {MOSTRAR_CAJAS && <><th>Cajas 7kg</th><th>Cajas 4kg</th><th>Cajas 5kg</th></>}
                      <th>Cestas/Jornal</th><th>Personal Proy.</th><th>Días Cosecha</th><th>Estado</th>
                      <th style={{ position: 'sticky', right: 0, background: 'var(--card2)', boxShadow: '-4px 0 6px -4px rgba(0,0,0,.15)' }}></th>
                    </tr>
                  </thead>
                  <tbody>
                    {registrosFiltrados.map(r => (
                      <tr key={r._id} className={excesoPersonal(r) ? 'fila-exceso' : undefined}
                        title={excesoPersonal(r) ? `Personal laborado (${r.calculado.totalPersonal}) mayor al proyectado (${r.calculado.personalProyectado}) para lo cosechado` : undefined}>
                        <td style={{ fontVariantNumeric: 'tabular-nums', fontSize: '.8rem', color: 'var(--muted)', whiteSpace: 'nowrap' }}>
                          {fechaCorta(r.fecha)}
                        </td>
                        <td style={{ fontWeight: 500, whiteSpace: 'nowrap' }}>
                          {r.loteCosecha?.finca} — {r.loteCosecha?.lote}
                        </td>
                        {MOSTRAR_CULTIVO && <>
                          <td style={{ fontSize: '.82rem', color: 'var(--muted)' }}>{r.cultivo?.nombre || '—'}</td>
                          <td style={{ fontSize: '.82rem', color: 'var(--muted)' }}>{r.tamano || '—'}</td>
                        </>}
                        <td style={{ textAlign: 'center' }}>{r.calculado?.totalPersonal ?? '—'}</td>
                        <td style={{ textAlign: 'center' }}>{r.cestas ?? '—'}</td>
                        <td style={{ textAlign: 'center' }}>{r.empaque ?? '—'}</td>
                        <td style={{ fontVariantNumeric: 'tabular-nums', fontSize: '.82rem' }}>{r.totalKilos ?? '—'}</td>
                        <td style={{ fontVariantNumeric: 'tabular-nums', fontSize: '.82rem' }}>{r.calculado?.pesoXCesta ?? '—'}</td>
                        <td style={{ fontVariantNumeric: 'tabular-nums', fontSize: '.82rem' }} title={r.calculado?.rendOrigen === 'manual' ? 'Escrito a mano (el registro no tiene peso)'
                            : r.calculado?.rendOrigen === 'empaque' ? `Por empaque: ${r.calculado.empaque7kg} cajas de 7 kg ÷ ${r.cestas} cestas (sin peso)` : 'Peso x cesta ÷ 15.4'}>
                          {r.calculado?.rendimiento ?? '—'}{r.calculado?.rendOrigen === 'manual' && <span style={{ color: 'var(--muted2)' }}>*</span>}
                          {r.calculado?.rendOrigen === 'empaque' && <div style={{ fontSize: '.66rem', color: 'var(--muted)' }}>por empaque</div>}
                        </td>
                        {MOSTRAR_CAJAS && <>
                        <td style={{ fontVariantNumeric: 'tabular-nums', fontSize: '.82rem', fontWeight: 600 }}>{r.calculado?.cajas7kg ?? '—'}</td>
                        <td style={{ fontVariantNumeric: 'tabular-nums', fontSize: '.82rem' }}>{r.calculado?.cajas4kg ?? '—'}</td>
                        <td style={{ fontVariantNumeric: 'tabular-nums', fontSize: '.82rem' }}>{r.calculado?.cajas5kg ?? '—'}</td>
                        </>}
                        <td style={{ fontVariantNumeric: 'tabular-nums', fontSize: '.82rem' }}>{r.calculado?.cestasXJornal ?? '—'}</td>
                        <td style={{ fontVariantNumeric: 'tabular-nums', fontSize: '.82rem', whiteSpace: 'nowrap' }}
                          title={r.calculado?.metaCestasPersona ? `Meta: ${r.calculado.metaCestasPersona} cestas por persona` : undefined}>
                          {r.calculado?.personalProyectado == null ? '—'
                            : r.calculado.personalProyectado}
                          {r.calculado?.metaCestasPersona && <div style={{ fontSize: '.66rem', color: 'var(--muted)' }}>meta {r.calculado.metaCestasPersona} cestas/pers.</div>}
                        </td>
                        <td style={{ textAlign: 'center', fontVariantNumeric: 'tabular-nums', fontSize: '.82rem' }}>{r.calculado?.diasCosecha ?? '—'}</td>
                        <td>
                          {r.calculado?.pendiente ? (
                            <span className="badge badge-gray">Pendiente</span>
                          ) : (
                            <span className={`badge ${COLOR_ESTADO[r.calculado?.estadoLote] || 'badge-gray'}`}>
                              {r.calculado?.estadoLote || '—'}
                            </span>
                          )}
                        </td>
                        <td className="celda-fija" style={{ position: 'sticky', right: 0, background: 'var(--card)', boxShadow: '-4px 0 6px -4px rgba(0,0,0,.15)' }}>
                          <div style={{ display: 'flex', gap: '.25rem' }}>
                            <button className="btn-ghost" style={{ padding: '.35rem .6rem' }} onClick={() => abrirEditar(r)} title="Editar registro">
                              <Pencil size={14} />
                            </button>
                            {usuario?.rol === 'admin' && (
                              <button className="btn-ghost" style={{ padding: '.35rem .6rem', color: 'var(--danger)' }} onClick={() => eliminarRegistro(r)} title="Eliminar registro">
                                <Trash2 size={14} />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  {registrosFiltrados.length > 0 && (
                    <tfoot>
                      <tr style={{ background: 'var(--card2)', borderTop: '2px solid var(--border)', fontWeight: 700 }}>
                        <td colSpan={MOSTRAR_CULTIVO ? 4 : 2} style={{ fontSize: '.78rem', textTransform: 'uppercase', letterSpacing: '.05em', color: 'var(--muted)' }}>
                          Totales / promedios ({registrosFiltrados.length} registros)
                        </td>
                        <td style={{ textAlign: 'center', fontVariantNumeric: 'tabular-nums', fontSize: '.85rem' }}>
                          <div style={{ fontSize: '.62rem', color: 'var(--muted)' }}>PROM.</div>
                          {fmtNum(resumen.personalReal)}
                        </td>
                        <td style={{ textAlign: 'center', fontVariantNumeric: 'tabular-nums', fontSize: '.85rem' }}>
                          <div style={{ fontSize: '.62rem', color: 'var(--muted)' }}>TOTAL</div>
                          {fmtNum(resumen.cestas)}
                        </td>
                        <td />
                        <td style={{ fontVariantNumeric: 'tabular-nums', fontSize: '.85rem' }}>
                          <div style={{ fontSize: '.62rem', color: 'var(--muted)' }}>PROM.</div>
                          {fmtNum(resumen.kilos)}
                        </td>
                        <td />
                        <td style={{ fontVariantNumeric: 'tabular-nums', fontSize: '.85rem' }}>
                          <div style={{ fontSize: '.62rem', color: 'var(--muted)' }}>PROM.</div>
                          {fmtNum(resumen.rend)}
                        </td>
                        {MOSTRAR_CAJAS && ['cajas7kg', 'cajas4kg', 'cajas5kg'].map(k => (
                          <td key={k} style={{ fontVariantNumeric: 'tabular-nums', fontSize: '.85rem' }}>
                            <div style={{ fontSize: '.62rem', color: 'var(--muted)' }}>TOTAL</div>
                            {fmtNum(resumen[k])}
                          </td>
                        ))}
                        <td style={{ fontVariantNumeric: 'tabular-nums', fontSize: '.85rem' }}>
                          <div style={{ fontSize: '.62rem', color: 'var(--muted)' }}>PROM.</div>
                          {fmtNum(resumen.cestasPorPersona)}
                        </td>
                        <td style={{ fontVariantNumeric: 'tabular-nums', fontSize: '.85rem' }}>
                          <div style={{ fontSize: '.62rem', color: 'var(--muted)' }}>PROM.</div>
                          {fmtNum(resumen.personalProyectado)}
                        </td>
                        <td colSpan={2} />
                        <td style={{ position: 'sticky', right: 0, background: 'var(--card2)', boxShadow: '-4px 0 6px -4px rgba(0,0,0,.15)' }} />
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            </div>
          )}
          {registrosFiltrados.length > 0 && (
            <KpiPersonalCosecha registros={registrosFiltrados} />
          )}
        </>
      )}

      {/* ── Catálogos ── */}
      {tab === 'ciclos' && <CiclosProduccion fincas={FINCAS} />}

      {tab === 'catalogos' && (
        <CatalogosProduccion onCambioLotes={cargarLotes} onCambioCultivos={cargarCultivos} />
      )}

      {/* ── Modal: editar registro ── */}
      {modalEditar && formEditar && (
        <Modal
          titulo={`Editar cosecha — ${modalEditar.loteCosecha?.finca} Lote ${modalEditar.loteCosecha?.lote}`}
          onClose={() => setModalEditar(null)}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <div>
              <label className="lbl">Fecha</label>
              <input className="inp" type="date" value={formEditar.fecha} max={hoy()}
                onChange={e => setFormEditar(p => ({ ...p, fecha: e.target.value }))} />
              {formEditar.fecha !== fechaInput(modalEditar.fecha) && (
                <div style={{ fontSize: '.74rem', color: 'var(--muted)', marginTop: '.3rem' }}>
                  Antes: {fechaCorta(modalEditar.fecha)}. Los días de cosecha y la etapa se recalculan con la fecha nueva.
                </div>
              )}
            </div>
            <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap' }}>
              <div style={{ flex: 1 }}>
                <label className="lbl">Jornales</label>
                <input className="inp" type="number" min="0" value={formEditar.jornales}
                  onChange={e => setFormEditar(p => ({ ...p, jornales: e.target.value }))} />
              </div>
              <div style={{ flex: 1 }}>
                <label className="lbl">Caporales</label>
                <input className="inp" type="number" min="0" value={formEditar.caporales}
                  onChange={e => setFormEditar(p => ({ ...p, caporales: e.target.value }))} />
              </div>
            </div>
            <div>
              <label className="lbl">Cestas</label>
              <input className="inp" type="number" min="0" value={formEditar.cestas}
                onChange={e => setFormEditar(p => ({ ...p, cestas: e.target.value }))} />
            </div>
            <div>
              <label className="lbl">Peso Neto (3 cestas)</label>
              <input className="inp" type="number" step="0.01" min="0" value={formEditar.totalKilos}
                onChange={e => setFormEditar(p => ({ ...p, totalKilos: e.target.value }))} />
            </div>
            <PreviaEmpaque pesoNeto={formEditar.totalKilos} cestas={formEditar.cestas} rendManual={formEditar.totalKilos === '' ? formEditar.rendAproximado : ''}
              variedad={modalEditar?.loteCosecha?.variedad} />
            <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap' }}>
              <div style={{ flex: 1, minWidth: 160 }}>
                <label className="lbl">Cultivo</label>
                <select className="inp" value={formEditar.cultivo} onChange={e => setFormEditar(p => ({ ...p, cultivo: e.target.value }))}>
                  <option value="">Sin especificar</option>
                  {cultivos.map(c => (
                    <option key={c._id} value={c._id}>{c.nombre}</option>
                  ))}
                </select>
              </div>
              <div style={{ flex: 1, minWidth: 140 }}>
                <label className="lbl">Tamaño</label>
                <select className="inp" value={formEditar.tamano} onChange={e => setFormEditar(p => ({ ...p, tamano: e.target.value }))}>
                  <option value="">Sin especificar</option>
                  {TAMANOS.map(t => (
                    <option key={t} value={t}>{t}</option>
                  ))}
                </select>
              </div>
              <div style={{ flex: 1, minWidth: 120 }}>
                <label className="lbl">Empaque</label>
                <input className="inp" type="number" min="0" value={formEditar.empaque}
                  onChange={e => setFormEditar(p => ({ ...p, empaque: e.target.value }))} />
              </div>
              <div style={{ flex: 1, minWidth: 120 }}>
                <label className="lbl">Presentación</label>
                <SelectPresentacion value={formEditar.presentacionKg} onChange={v => setFormEditar(p => ({ ...p, presentacionKg: v }))} />
              </div>
            </div>
            <div style={{ display: 'flex', gap: '.75rem', marginTop: '.5rem', flexWrap: 'wrap' }}>
              <button className="btn-secondary" style={{ flex: 1 }} onClick={() => setModalEditar(null)}>Cancelar</button>
              <button className="btn-primary" style={{ flex: 1, justifyContent: 'center' }} onClick={guardarEdicion} disabled={guardandoEditar}>
                {guardandoEditar ? <span className="spinner" /> : <Save size={15} />} Guardar
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}
