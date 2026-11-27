// src/components/KpiPersonalCosecha.jsx
// KPI de rendimiento de personal en cosecha (Producción Finca > Historial).
// Compara el personal real (jornales + caporales) contra el proyectado por
// peso/rendimiento (Parámetro Cesta ÷ meta de cestas por persona).
// Solo cuentan los registros que tienen ambos datos.
import { useMemo } from 'react'
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend, ReferenceLine,
} from 'recharts'
import { fechaCorta } from '../utils/fecha'

const C_REAL = '#1f7a33'   // Personal real (verde corporativo)
const C_PROY = '#3b78c4'   // Personal proyectado (azul) — par validado para daltonismo
const r2 = (n) => Math.round(n * 100) / 100
const fmt = (n) => (n == null ? '—' : Number(n).toLocaleString('es-HN', { maximumFractionDigits: 1 }))

const ejeTxt = { fontSize: 12, fill: '#6c757d' }

function Tile({ titulo, valor, detalle }) {
  return (
    <div className="card" style={{ padding: '1rem 1.1rem' }}>
      <div style={{ fontSize: '.75rem', color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '.05em' }}>{titulo}</div>
      <div style={{ fontSize: '1.5rem', fontWeight: 700, marginTop: '.25rem', fontVariantNumeric: 'tabular-nums' }}>{valor}</div>
      {detalle && <div style={{ fontSize: '.78rem', color: 'var(--muted)', marginTop: '.15rem' }}>{detalle}</div>}
    </div>
  )
}

function TooltipDia({ active, payload, label }) {
  if (!active || !payload?.length) return null
  const d = payload[0].payload
  return (
    <div style={{ background: '#fff', border: '1px solid var(--border)', borderRadius: 4, padding: '.5rem .7rem', fontSize: '.82rem', boxShadow: '0 2px 8px rgba(0,0,0,.08)' }}>
      <div style={{ fontWeight: 600, marginBottom: '.25rem' }}>{label}</div>
      <div><span style={{ display: 'inline-block', width: 10, height: 10, background: C_REAL, borderRadius: 2, marginRight: 6 }} />Real: <b>{fmt(d.real)}</b></div>
      <div><span style={{ display: 'inline-block', width: 10, height: 10, background: C_PROY, borderRadius: 2, marginRight: 6 }} />Proyectado: <b>{fmt(d.proyectado)}</b></div>
      <div style={{ color: d.real > d.proyectado ? 'var(--danger)' : 'var(--muted)', marginTop: '.2rem' }}>
        {d.real > d.proyectado ? `${fmt(d.real - d.proyectado)} personas de más` : 'Dentro de lo proyectado'}
      </div>
    </div>
  )
}

function TooltipLote({ active, payload }) {
  if (!active || !payload?.length) return null
  const d = payload[0].payload
  return (
    <div style={{ background: '#fff', border: '1px solid var(--border)', borderRadius: 4, padding: '.5rem .7rem', fontSize: '.82rem', boxShadow: '0 2px 8px rgba(0,0,0,.08)' }}>
      <div style={{ fontWeight: 600, marginBottom: '.25rem' }}>{d.lote}</div>
      <div>Cumplimiento: <b>{d.cumplimiento}%</b></div>
      <div style={{ color: 'var(--muted)' }}>Proyectado {fmt(d.proyectado)} / real {fmt(d.real)} ({d.registros} registros)</div>
    </div>
  )
}

export default function KpiPersonalCosecha({ registros }) {
  const datos = useMemo(() => {
    const validos = registros.filter(r => r.calculado?.totalPersonal != null && r.calculado?.personalProyectado != null)
    if (!validos.length) return null
    const sum = (arr, f) => arr.reduce((a, r) => a + f(r), 0)
    const real = sum(validos, r => r.calculado.totalPersonal)
    const proy = sum(validos, r => r.calculado.personalProyectado)
    const exceso = validos.filter(r => r.calculado.totalPersonal > r.calculado.personalProyectado).length

    // Por día (suma de todos los lotes filtrados), en orden cronológico
    const porDia = new Map()
    validos.forEach(r => {
      const k = String(r.fecha).slice(0, 10)
      const d = porDia.get(k) || { k, real: 0, proyectado: 0 }
      d.real += r.calculado.totalPersonal; d.proyectado += r.calculado.personalProyectado
      porDia.set(k, d)
    })
    const dias = [...porDia.values()].sort((a, b) => a.k.localeCompare(b.k))
      .map(d => ({ fecha: fechaCorta(d.k), real: r2(d.real), proyectado: r2(d.proyectado) }))

    // Por lote: cumplimiento = proyectado ÷ real × 100 (100% = justo lo que pedía la cosecha)
    const porLote = new Map()
    validos.forEach(r => {
      const k = `${r.loteCosecha?.finca || ''} — ${r.loteCosecha?.lote || ''}`
      const d = porLote.get(k) || { lote: k, real: 0, proyectado: 0, registros: 0 }
      d.real += r.calculado.totalPersonal; d.proyectado += r.calculado.personalProyectado; d.registros++
      porLote.set(k, d)
    })
    const lotes = [...porLote.values()]
      .map(d => ({ ...d, real: r2(d.real), proyectado: r2(d.proyectado), cumplimiento: d.real ? Math.round(d.proyectado / d.real * 100) : 0 }))
      .sort((a, b) => a.cumplimiento - b.cumplimiento)

    return {
      n: validos.length, exceso, dias, lotes,
      promReal: r2(real / validos.length), promProy: r2(proy / validos.length),
      cumplimiento: real ? Math.round(proy / real * 100) : null,
    }
  }, [registros])

  if (!datos) return null
  const altoLotes = Math.max(160, datos.lotes.length * 34 + 40)

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', marginTop: '1rem' }}>
      <div className="titulo-seccion">Rendimiento de personal</div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '1rem' }}>
        <Tile titulo="Personal real promedio" valor={fmt(datos.promReal)} detalle="personas por registro" />
        <Tile titulo="Personal proyectado promedio" valor={fmt(datos.promProy)} detalle="según peso y rendimiento" />
        <Tile titulo="Cumplimiento" valor={datos.cumplimiento != null ? `${datos.cumplimiento}%` : '—'} detalle="proyectado ÷ real; 100% = justo" />
        <Tile titulo="Registros con exceso" valor={`${datos.exceso} de ${datos.n}`} detalle={`${Math.round(datos.exceso / datos.n * 100)}% pasados de personal`} />
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(380px, 1fr))', gap: '1rem' }}>
        <div className="card">
          <div style={{ fontWeight: 600, marginBottom: '.15rem' }}>Personal real vs. proyectado por día</div>
          <div style={{ fontSize: '.78rem', color: 'var(--muted)', marginBottom: '.75rem' }}>Suma de todos los lotes del filtro</div>
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={datos.dias} barGap={2} margin={{ top: 4, right: 8, left: -12, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke="#eef0f2" />
              <XAxis dataKey="fecha" tick={ejeTxt} tickLine={false} axisLine={{ stroke: '#dee2e6' }} interval="preserveStartEnd" />
              <YAxis tick={ejeTxt} tickLine={false} axisLine={false} allowDecimals={false} />
              <Tooltip content={<TooltipDia />} cursor={{ fill: 'rgba(0,0,0,.04)' }} />
              <Legend iconType="square" wrapperStyle={{ fontSize: 12 }} formatter={(v) => <span style={{ color: '#343a40' }}>{v}</span>} />
              <Bar dataKey="real" name="Personal real" fill={C_REAL} radius={[4, 4, 0, 0]} maxBarSize={22} />
              <Bar dataKey="proyectado" name="Personal proyectado" fill={C_PROY} radius={[4, 4, 0, 0]} maxBarSize={22} />
            </BarChart>
          </ResponsiveContainer>
        </div>

        <div className="card">
          <div style={{ fontWeight: 600, marginBottom: '.15rem' }}>Cumplimiento de personal por lote</div>
          <div style={{ fontSize: '.78rem', color: 'var(--muted)', marginBottom: '.75rem' }}>Proyectado ÷ real. Debajo de 100% el lote anduvo con más gente de la que pedía la cosecha</div>
          <ResponsiveContainer width="100%" height={altoLotes}>
            <BarChart data={datos.lotes} layout="vertical" margin={{ top: 16, right: 16, left: 8, bottom: 0 }}>
              <CartesianGrid horizontal={false} stroke="#eef0f2" />
              <XAxis type="number" tick={ejeTxt} tickLine={false} axisLine={{ stroke: '#dee2e6' }} unit="%" domain={[0, (max) => Math.max(120, Math.ceil(max / 10) * 10)]} />
              <YAxis type="category" dataKey="lote" tick={ejeTxt} tickLine={false} axisLine={false} width={120} />
              <Tooltip content={<TooltipLote />} cursor={{ fill: 'rgba(0,0,0,.04)' }} />
              <ReferenceLine x={100} stroke="#343a40" strokeDasharray="4 3" label={{ value: 'Meta 100%', position: 'top', fontSize: 11, fill: '#343a40' }} />
              <Bar dataKey="cumplimiento" name="Cumplimiento" fill={C_REAL} radius={[0, 4, 4, 0]} maxBarSize={18}
                label={{ position: 'insideRight', fontSize: 11, fill: '#ffffff', fontWeight: 600, formatter: (v) => `${v}%` }} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  )
}
