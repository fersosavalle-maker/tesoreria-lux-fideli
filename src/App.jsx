import { useEffect, useState } from 'react';
import { almacen, useBase } from './datos/almacen.js';
import { Icono } from './Comunes.jsx';
import { Inicio, Pagar, Pagos } from './Hermano.jsx';
import { Ficha, Hermanos, Panel, Pendientes, Tesoro } from './Tesorero.jsx';

const ROLES = {
  hermano: [['inicio', 'Inicio'], ['pagar', 'Pagar'], ['pagos', 'Mis pagos']],
  tesorero: [['panel', 'Panel'], ['pendientes', 'Validar'], ['hermanos', 'Hermanos'], ['tesoro', 'Tesoro']],
};
const ICONOS = { inicio: 'inicio', pagar: 'pagar', pagos: 'pagos', panel: 'panel', pendientes: 'pendientes',
  hermanos: 'hermanos', tesoro: 'tesoro' };
const VISTAS = Object.values(ROLES).flat().map(([v]) => v);

function leerVista() {
  const h = location.hash.slice(1);
  return VISTAS.includes(h) ? h : 'inicio';
}

export default function App() {
  const db = useBase();
  const [vista, setVista] = useState(leerVista);
  const [ficha, setFicha] = useState(null);
  useEffect(() => {
    const cambio = () => { setVista(leerVista()); window.scrollTo(0, 0); };
    window.addEventListener('hashchange', cambio);
    return () => window.removeEventListener('hashchange', cambio);
  }, []);
  const rol = ROLES.hermano.some(([v]) => v === vista) ? 'hermano' : 'tesorero';
  const pendientes = db.pagos.filter((p) => p.estado === 'pendiente').length;
  const pantallas = {
    inicio: <Inicio />, pagar: <Pagar key={db.pagos.length} />, pagos: <Pagos />,
    panel: <Panel abrirFicha={setFicha} />, pendientes: <Pendientes />,
    hermanos: <Hermanos abrirFicha={setFicha} />, tesoro: <Tesoro />,
  };

  return (
    <div className={`app rol-${rol}`}>
      <div className="demo">
        <span>Demostración con datos inventados</span>
        <div className="demo-roles" role="group" aria-label="Ver la app como">
          {['hermano', 'tesorero'].map((r) => (
            <button key={r} className={rol === r ? 'activo' : ''} aria-pressed={rol === r}
              onClick={() => { location.hash = ROLES[r][0][0]; }}>
              {r === 'hermano' ? 'Hermano' : 'Tesorero'}
            </button>
          ))}
        </div>
        <button className="demo-reiniciar" onClick={() => { almacen.reiniciar(); setFicha(null); }}>Reiniciar</button>
      </div>
      <header className="barra">
        <span className="sello-logia" aria-hidden="true">598</span>
        <div>
          <p className="barra-titulo">Tesorería</p>
          <p className="barra-sub">R:. L:. Lux Fideli</p>
        </div>
      </header>
      <main className="contenido">{pantallas[vista]}</main>
      <nav className="pestanias" aria-label="Secciones">
        {ROLES[rol].map(([v, et]) => (
          <a key={v} href={`#${v}`} className={vista === v ? 'activa' : ''} aria-current={vista === v ? 'page' : undefined}>
            <Icono nombre={ICONOS[v]} />
            <span>{et}</span>
            {v === 'pendientes' && pendientes > 0 && <b className="globo">{pendientes}</b>}
          </a>
        ))}
      </nav>
      {ficha && <Ficha personaId={ficha} onCerrar={() => setFicha(null)} />}
    </div>
  );
}
