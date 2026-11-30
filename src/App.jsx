import { useEffect, useState } from 'react';
import { iniciar, pedirLink, reiniciarDemo, reintentar, salir, useApp, verificarCodigo } from './datos/almacen.js';
import { Icono } from './Comunes.jsx';
import { Inicio, Pagar, Pagos } from './Hermano.jsx';
import { Ficha, Hermanos, Panel, Pendientes, Tesoro } from './Tesorero.jsx';

const ROLES = {
  hermano: [['inicio', 'Inicio'], ['pagar', 'Pagar'], ['pagos', 'Mis pagos']],
  tesorero: [['panel', 'Panel'], ['pendientes', 'Validar'], ['hermanos', 'Hermanos'], ['tesoro', 'Tesoro']],
};
const VISTAS = Object.values(ROLES).flat().map(([v]) => v);
const esDeHermano = (v) => ROLES.hermano.some(([x]) => x === v);

function Barra() {
  return (
    <header className="barra">
      <span className="sello-logia" aria-hidden="true">598</span>
      <div>
        <p className="barra-titulo">Tesorería</p>
        <p className="barra-sub">R:. L:. Lux Fideli</p>
      </div>
    </header>
  );
}

function Entrar() {
  const [email, setEmail] = useState('');
  const [enviado, setEnviado] = useState(false);
  const [codigo, setCodigo] = useState('');
  const [error, setError] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const verificar = async (ev) => {
    ev.preventDefault();
    if (codigo.replace(/\D/g, '').length < 6) return setError('Escribí los números del código que te llegó.');
    setOcupado(true); setError('');
    try { await verificarCodigo(email, codigo); }
    catch (err) { setError(err.message); setOcupado(false); }
  };
  const enviar = async (ev) => {
    ev.preventDefault();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) return setError('Escribí tu mail completo.');
    setOcupado(true); setError('');
    try { await pedirLink(email); setEnviado(true); }
    catch (err) { setError(err.message); }
    finally { setOcupado(false); }
  };
  return (
    <div className="app">
      <Barra />
      <main className="contenido">
        {enviado ? (
          <form className="formulario" onSubmit={verificar} noValidate>
            <h1>Revisá tu correo</h1>
            <p className="sub">Te mandamos un código a <strong>{email.trim().toLowerCase()}</strong>. Si no llega en unos
              minutos, mirá en Spam.</p>
            <label htmlFor="codigo">Código</label>
            <input id="codigo" className="codigo" inputMode="numeric" autoComplete="one-time-code" maxLength={10}
              value={codigo} onChange={(ev) => setCodigo(ev.target.value)} />
            {error && <p className="error" role="alert">{error}</p>}
            <button className="btn ancho" type="submit" disabled={ocupado}>{ocupado ? 'Entrando…' : 'Entrar'}</button>
            <p className="ayuda">Si en el mail te llegó un link en lugar de un código, tocalo desde este mismo dispositivo.</p>
            <div className="acciones">
              <button type="button" className="btn secundario" onClick={() => { setEnviado(false); setCodigo(''); setError(''); }}>Usar otro mail</button>
            </div>
          </form>
        ) : (
          <form className="formulario" onSubmit={enviar} noValidate>
            <h1>Entrar</h1>
            <p className="sub">Con el mail que figura en el padrón de la logia. No hace falta contraseña: te mandamos un código.</p>
            <label htmlFor="email">Tu mail</label>
            <input id="email" type="email" inputMode="email" autoComplete="email" value={email}
              onChange={(ev) => setEmail(ev.target.value)} />
            {error && <p className="error" role="alert">{error}</p>}
            <button className="btn ancho" type="submit" disabled={ocupado}>{ocupado ? 'Enviando…' : 'Mandame el código'}</button>
          </form>
        )}
      </main>
    </div>
  );
}

function Mensaje({ titulo, texto, accion }) {
  return (
    <div className="app">
      <Barra />
      <main className="contenido"><section className="hecho"><h1>{titulo}</h1><p>{texto}</p>{accion}</section></main>
    </div>
  );
}

export default function App() {
  const app = useApp();
  const db = app.db;
  const [hash, setHash] = useState(() => location.hash.slice(1));
  const [ficha, setFicha] = useState(null);
  useEffect(() => { iniciar(); }, []);
  useEffect(() => {
    const cambio = () => { setHash(location.hash.slice(1)); window.scrollTo(0, 0); };
    window.addEventListener('hashchange', cambio);
    return () => window.removeEventListener('hashchange', cambio);
  }, []);

  if (app.fase === 'cargando') return <Mensaje titulo="Cargando…" texto="Un momento." />;
  if (app.fase === 'sin-sesion') return <Entrar />;
  if (app.fase === 'error') {
    return <Mensaje titulo="No se pudo cargar" texto={app.error}
      accion={<div className="acciones"><button className="btn" onClick={reintentar}>Reintentar</button>
        <button className="btn secundario" onClick={salir}>Salir</button></div>} />;
  }

  const demo = app.modo === 'demo';
  const staff = demo || db.rol === 'tesorero' || db.rol === 'revisor';
  const tieneCuenta = Boolean(db.yo);
  if (!staff && !tieneCuenta) {
    return <Mensaje titulo="Tu usuario no está vinculado" texto="Tu mail no coincide con ninguna ficha activa del padrón. Hablá con el tesorero."
      accion={<div className="acciones"><button className="btn secundario" onClick={salir}>Salir</button></div>} />;
  }

  let vista = VISTAS.includes(hash) ? hash : (staff && !demo ? 'panel' : 'inicio');
  if (!esDeHermano(vista) && !staff) vista = 'inicio';
  if (esDeHermano(vista) && !tieneCuenta) vista = 'panel';
  const rol = esDeHermano(vista) ? 'hermano' : 'tesorero';
  const pendientes = staff ? db.pagos.filter((p) => p.estado === 'pendiente').length : 0;
  const pantallas = {
    inicio: <Inicio />, pagar: <Pagar key={db.pagos.length} />, pagos: <Pagos />,
    panel: <Panel abrirFicha={setFicha} />, pendientes: <Pendientes />,
    hermanos: <Hermanos abrirFicha={setFicha} />, tesoro: <Tesoro />,
  };
  const etiquetas = demo ? { hermano: 'Hermano', tesorero: 'Tesorero' } : { hermano: 'Mi cuenta', tesorero: 'Tesorería' };

  return (
    <div className={`app rol-${rol}`}>
      <div className="demo">
        <span>{demo ? 'Demostración con datos inventados' : db.email}</span>
        {staff && tieneCuenta && (
          <div className="demo-roles" role="group" aria-label="Ver">
            {['hermano', 'tesorero'].map((r) => (
              <button key={r} className={rol === r ? 'activo' : ''} aria-pressed={rol === r}
                onClick={() => { location.hash = ROLES[r][0][0]; }}>{etiquetas[r]}</button>
            ))}
          </div>
        )}
        {demo
          ? <button className="demo-reiniciar" onClick={() => { reiniciarDemo(); setFicha(null); }}>Reiniciar</button>
          : <button className="demo-reiniciar" onClick={salir}>Salir</button>}
      </div>
      <Barra />
      <main className="contenido">{pantallas[vista]}</main>
      <nav className="pestanias" aria-label="Secciones">
        {ROLES[rol].map(([v, et]) => (
          <a key={v} href={`#${v}`} className={vista === v ? 'activa' : ''} aria-current={vista === v ? 'page' : undefined}>
            <Icono nombre={v} />
            <span>{et}</span>
            {v === 'pendientes' && pendientes > 0 && <b className="globo">{pendientes}</b>}
          </a>
        ))}
      </nav>
      {ficha && <Ficha personaId={ficha} onCerrar={() => setFicha(null)} />}
    </div>
  );
}
