import { useState } from 'react';
import { hacer, useBase } from './datos/almacen.js';
import { cargoVigente, categoriaDe, estadoCuenta, estadoPrestamo, mesesDelAnio, pendienteDeCargo, posicion, rolActivo, valorCapita } from './datos/demo.js';
import { CATEGORIAS, MESES, capitas, etiquetaCargo, fecha, periodoLargo, pesos } from './datos/formato.js';
import { Aviso, Dialogo, GrillaAnio, GRADOS, MEDIOS, apellido, nombreCorto } from './Comunes.jsx';

const ir = (vista) => { location.hash = vista; };
const ROLES_APP = [
  ['tesorero', 'Tesorero', 'Ve todo y opera la tesorería.'],
  ['revisor', 'Revisor de cuentas', 'Ve todo, incluidas las ayudas económicas. Aprueba los pagos del tesorero.'],
  ['admin', 'Administrador', 'Da y quita estos accesos.'],
];
const rolesDe = (db, p) => (p.userId ? ROLES_APP.filter(([r]) => rolActivo(db, p.userId, r)).map(([, et]) => et) : []);
const pagan = (p) => p.estado === 'activo' && p.condicion !== 'exenta';

function useAviso() {
  const [texto, setTexto] = useState('');
  const mostrar = (t) => { setTexto(t); setTimeout(() => setTexto(''), 3500); };
  return [texto, mostrar];
}

export function Panel({ abrirFicha }) {
  const db = useBase();
  const [aviso, mostrar] = useAviso();
  const [generando, setGenerando] = useState(false);
  const pos = posicion(db);
  const mesIdx = Number(db.hoy.slice(5, 7)) - 1;
  const periodo = db.hoy.slice(0, 7);
  const mes = MESES[mesIdx];
  const activos = db.personas.filter(pagan);
  const delMes = activos.map((p) => ({ p, estado: mesesDelAnio(db, p.id)[mesIdx].estado }));
  const repetidos = new Set(activos.map((p) => p.apellido).filter((a, i, xs) => xs.indexOf(a) !== i));
  const rotulo = (p) => (repetidos.has(p.apellido) ? `${apellido(p)} ${p.nombres.charAt(0)}.` : apellido(p));
  const cuenta = (e) => delMes.filter((x) => x.estado === e).length;
  const faltaGenerar = activos.some((p) => !db.cargos.some((c) => c.personaId === p.id && c.periodo === periodo && c.concepto === 'capita'));
  const generar = async () => {
    setGenerando(true);
    try {
      const n = await hacer('generarCapitas', periodo);
      mostrar(`Listo: ${n} cápitas de ${mes} generadas. Los saldos a favor ya se aplicaron.`);
    } catch (err) { mostrar(err.message); } finally { setGenerando(false); }
  };
  const morosos = db.personas
    .map((p) => ({ p, e: estadoCuenta(db, p.id) }))
    .filter((x) => x.e.capitasAdeudadas >= 2)
    .sort((a, b) => b.e.capitasAdeudadas - a.e.capitasAdeudadas);
  const pendientes = db.pagos.filter((p) => p.estado === 'pendiente').length;
  const pedidos = (db.solicitudes || []).filter((s) => s.estado === 'pendiente').sort((a, b) => a.creado.localeCompare(b.creado));
  const [atendiendo, setAtendiendo] = useState(null);
  const atender = async (s) => {
    setAtendiendo(s.id);
    try {
      await hacer('atenderSolicitud', s.id);
      mostrar('Marcado como atendido.');
    } catch (err) { mostrar(err.message); } finally { setAtendiendo(null); }
  };
  return (
    <>
      <h1>{mes.charAt(0).toUpperCase() + mes.slice(1)} de {db.hoy.slice(0, 4)}</h1>
      <p className="sub">Tesorería · al {fecha(db.hoy)}</p>
      {db.sinApertura && db.rol === 'tesorero' && (
        <div className="llamado"><p>Antes de generar cápitas hay que cargar los saldos iniciales del traspaso.</p></div>
      )}
      {(db.avisos || []).some((a) => a.mailEstado === 'error') && (
        <div className="llamado">
          <p>{db.avisos.filter((a) => a.mailEstado === 'error').length} avisos no se pudieron mandar por mail. Revisá en Supabase
            la función enviar-avisos y sus secretos de Gmail.</p>
        </div>
      )}
      {db.rol === 'tesorero' && !db.ajustes?.alias && !db.ajustes?.cvu && (
        <div className="llamado">
          <p>Los hermanos todavía no ven a dónde transferir.</p>
          <button className="btn secundario" onClick={() => ir('tesoro')}>Cargar los datos para pagar</button>
        </div>
      )}
      {faltaGenerar && db.rol === 'tesorero' && !db.sinApertura && periodo >= db.apertura.fecha.slice(0, 7) && (
        <div className="llamado">
          <p>Las cápitas de {mes} todavía no se generaron.</p>
          <button className="btn" onClick={generar} disabled={generando}>{generando ? 'Generando…' : `Generar cápitas de ${mes}`}</button>
        </div>
      )}
      {pedidos.length > 0 && (
        <section className="bloque">
          <h2>{pedidos.length === 1 ? 'Un pedido' : `${pedidos.length} pedidos`} de libre deuda</h2>
          <ul className="lista">
            {pedidos.map((s) => {
              const p = db.personas.find((x) => x.id === s.personaId);
              const e = estadoCuenta(db, s.personaId);
              const debe = e.capitasAdeudadas > 0 || e.derechosPesos > 0;
              return (
                <li key={s.id} className="pedido-ld">
                  <button className="fila" onClick={() => abrirFicha(s.personaId)}>
                    <div>
                      <p className="fila-titulo">{p ? nombreCorto(p) : 'Hermano'}</p>
                      <p className="fila-sub">Lo pidió el {fecha(s.creado)}{s.nota ? ` · ${s.nota}` : ''}</p>
                    </div>
                    <div className="fila-der">
                      <p className={`monto ${debe ? 'debe' : ''}`}>{debe ? pesos(e.deudaHoy) : 'Al día'}</p>
                      {debe && e.capitasAdeudadas > 0 && <p className="fila-sub">{capitas(e.capitasAdeudadas)}</p>}
                    </div>
                  </button>
                  {db.rol === 'tesorero' && (
                    <button className="btn secundario chico" onClick={() => atender(s)} disabled={atendiendo === s.id}>
                      {atendiendo === s.id ? 'Guardando…' : 'Ya lo atendí'}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}
      <div className="cifras">
        <div><p className="cifra-et">En tu poder</p><p className="cifra-val">{pesos(pos.enPoder)}</p></div>
        <div><p className="cifra-et">Gran Tesorería</p><p className="cifra-val">{pesos(pos.saldoGT)}</p></div>
        <button className="cifra-btn" onClick={() => ir('pendientes')}>
          <p className="cifra-et">Para validar</p><p className="cifra-val">{pendientes}</p>
        </button>
      </div>
      <section className="bloque">
        <h2>{cuenta('pagada')} de {activos.length} hermanos pagaron {mes}</h2>
        <ul className="cobranza">
          {delMes.map(({ p, estado }) => (
            <li key={p.id}>
              <button className={`sello ${estado}`} onClick={() => abrirFicha(p.id)}
                aria-label={`${nombreCorto(p)}: ${estado === 'pagada' ? 'pagó' : estado === 'revision' ? 'en revisión' : 'debe'}`}>
                <span className="mes">{rotulo(p)}</span>
              </button>
            </li>
          ))}
        </ul>
        <p className="leyenda">
          <span><i className="sello pagada" />{cuenta('pagada')} pagaron</span>
          <span><i className="sello revision" />{cuenta('revision')} en revisión</span>
          <span><i className="sello debe" />{cuenta('debe')} deben</span>
        </p>
      </section>
      <section className="bloque">
        <h2>Deben dos cápitas o más</h2>
        {morosos.length === 0 ? <p className="vacio">Nadie debe más de una cápita.</p> : (
          <ul className="lista">
            {morosos.map(({ p, e }) => (
              <li key={p.id}>
                <button className="fila" onClick={() => abrirFicha(p.id)}>
                  <div>
                    <p className="fila-titulo">{nombreCorto(p)}</p>
                    <p className="fila-sub">{p.estado === 'suspendido' ? `Suspendido · ${p.motivoEstado}` : GRADOS[p.grado]}</p>
                  </div>
                  <div className="fila-der">
                    <p className="monto debe">{pesos(e.deudaHoy)}</p>
                    <p className="fila-sub">{capitas(e.capitasAdeudadas)}</p>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      <Aviso texto={aviso} />
    </>
  );
}

export function Pendientes() {
  const db = useBase();
  const [rechazando, setRechazando] = useState(null);
  const [motivo, setMotivo] = useState('');
  const [aviso, mostrar] = useAviso();
  const lista = db.pagos.filter((p) => p.estado === 'pendiente').sort((a, b) => a.fecha.localeCompare(b.fecha));
  const persona = (id) => db.personas.find((p) => p.id === id);

  const okAprobar = async (p) => {
    const quien = nombreCorto(persona(p.personaId));
    try {
      const r = await hacer('aprobar', p.id);
      mostrar(`Aprobado. Recibo N.º ${r.recibo} emitido para ${quien}.`);
    } catch (err) { mostrar(err.message); }
  };
  const okRechazar = async (p) => {
    if (!motivo.trim()) return;
    try {
      await hacer('rechazar', p.id, motivo);
      setRechazando(null); setMotivo('');
      mostrar('Rechazado. El hermano ve el motivo y puede volver a informarlo.');
    } catch (err) { mostrar(err.message); }
  };

  return (
    <>
      <h1>Pagos para validar</h1>
      <p className="sub">Compará cada comprobante con la billetera antes de aprobar.</p>
      {lista.length === 0 && <p className="vacio">No hay pagos para validar.</p>}
      <ul className="tarjetas">
        {lista.map((p) => {
          const h = persona(p.personaId);
          const e = estadoCuenta(db, h.id);
          return (
            <li key={p.id} className="tarjeta">
              <div className="tarjeta-cab">
                <div>
                  <p className="fila-titulo">{nombreCorto(h)}</p>
                  <p className="fila-sub">Debe {capitas(e.capitasAdeudadas)} · {pesos(e.deudaHoy)}</p>
                </div>
                <p className="monto grande">{pesos(p.monto)}</p>
              </div>
              <dl className="datos">
                <div><dt>Fecha</dt><dd>{fecha(p.fecha)}</dd></div>
                <div><dt>Medio</dt><dd>{MEDIOS[p.medio]}</dd></div>
                {p.nroOperacion && <div><dt>Operación</dt><dd>{p.nroOperacion}</dd></div>}
                {p.titular && <div><dt>Pagó</dt><dd className="alerta">{p.titular} (otra persona)</dd></div>}
              </dl>
              {p.comprobante && (/\.pdf$/i.test(p.comprobanteRuta || '')
                ? <a className="enlace" href={p.comprobante} target="_blank" rel="noreferrer">Abrir el comprobante (PDF)</a>
                : <img className="comprobante" src={p.comprobante} alt={`Comprobante de ${nombreCorto(h)}`} />)}
              {!p.comprobante && <p className="fila-sub">Sin comprobante adjunto.</p>}
              {rechazando === p.id ? (
                <div className="rechazo">
                  <label htmlFor={`motivo-${p.id}`}>Motivo del rechazo (lo ve el hermano)</label>
                  <textarea id={`motivo-${p.id}`} rows="2" value={motivo} onChange={(ev) => setMotivo(ev.target.value)} />
                  <div className="acciones">
                    <button className="btn peligro" disabled={!motivo.trim()} onClick={() => okRechazar(p)}>Rechazar</button>
                    <button className="btn secundario" onClick={() => { setRechazando(null); setMotivo(''); }}>Cancelar</button>
                  </div>
                </div>
              ) : (
                <div className="acciones">
                  <button className="btn" onClick={() => okAprobar(p)}>Aprobar y emitir recibo</button>
                  <button className="btn secundario" onClick={() => setRechazando(p.id)}>Rechazar</button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <p className="nota">Los pagos que informes vos los aprueba el revisor de cuentas: nadie aprueba sus propios pagos.</p>
      <Aviso texto={aviso} />
    </>
  );
}

const FILTROS = {
  todos: ['Todos', () => true],
  deuda: ['Con deuda', (p, e) => e.deudaHoy > 0],
  aldia: ['Al día', (p, e) => pagan(p) && e.deudaHoy === 0],
  otros: ['Suspendidos y bajas', (p) => p.estado === 'suspendido' || p.estado === 'baja'],
  candidatos: ['Candidatos', (p) => p.estado === 'candidato'],
};

export function Hermanos({ abrirFicha }) {
  const db = useBase();
  const [filtro, setFiltro] = useState('todos');
  const [busqueda, setBusqueda] = useState('');
  const filas = db.personas
    .map((p) => ({ p, e: estadoCuenta(db, p.id) }))
    .filter(({ p, e }) => FILTROS[filtro][1](p, e))
    .filter(({ p }) => `${p.apellido} ${p.nombres}`.toLowerCase().includes(busqueda.toLowerCase()))
    .sort((a, b) => a.p.apellido.localeCompare(b.p.apellido));
  return (
    <>
      <h1>Hermanos</h1>
      <p className="sub">{db.personas.filter((p) => p.estado === 'activo').length} activos en el padrón</p>
      <input className="buscar" type="search" placeholder="Buscar por apellido o nombre" aria-label="Buscar hermano"
        value={busqueda} onChange={(ev) => setBusqueda(ev.target.value)} />
      <div className="chips" role="group" aria-label="Filtrar">
        {Object.entries(FILTROS).map(([k, [et]]) => (
          <button key={k} className={`chip-btn ${filtro === k ? 'activo' : ''}`} aria-pressed={filtro === k}
            onClick={() => setFiltro(k)}>{et}</button>
        ))}
      </div>
      <ul className="lista">
        {filas.map(({ p, e }) => (
          <li key={p.id}>
            <button className="fila" onClick={() => abrirFicha(p.id)}>
              <div>
                <p className="fila-titulo">{nombreCorto(p)}</p>
                <p className="fila-sub">{GRADOS[p.grado]}{p.nota ? ` · ${p.nota}` : ''}{p.estado === 'suspendido' || p.estado === 'baja' ? ` · ${p.estado === 'baja' ? 'Baja' : 'Suspendido'}` : ''}
                  {rolesDe(db, p).map((et) => <span key={et} className="chip aprobado rol-chip">{et}</span>)}</p>
              </div>
              <div className="fila-der">
                {p.condicion === 'exenta' ? <p className="fila-sub">Exento</p>
                  : e.deudaHoy > 0 ? <p className="monto debe">{pesos(e.deudaHoy)}</p>
                  : <p className="fila-sub">{e.saldoAFavor > 0 ? `${pesos(e.saldoAFavor)} a favor` : 'Al día'}</p>}
              </div>
            </button>
          </li>
        ))}
      </ul>
      {filas.length === 0 && <p className="vacio">No hay hermanos con ese filtro.</p>}
    </>
  );
}

const ESTADO_PAGO = { aprobado: 'Aprobado', rechazado: 'Rechazado', anulado: 'Anulado' };

// Derechos de la logia (en cápitas, congeladas al valor del día) y aranceles de la Gran Logia que se cobran por hermano
const DERECHOS = [['aumento_salario', 'Aumento de salario', 5], ['exaltacion', 'Exaltación', 7]];
const NO_POR_HERMANO = new Set(['Cuota Gran Logia', 'Cápita Social', 'Estudios Superiores', 'Menores de 25 años',
  'Cápita Locación', 'Iniciación', 'Ascenso', 'Exaltación', 'Duplicado de Carta Constitutiva']);

// Para comparar lo que escribe el tesorero con las sugerencias, sin importar mayúsculas ni tildes
const normal = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();
const aNumero = (t) => Math.round(Number(String(t).replace(/\D/g, ''))) || 0;

// Cobros y cargos del hermano: concepto e importe los escribe el tesorero; las sugerencias solo ayudan a completar
function DerechosDeLaFicha({ db, p }) {
  const [concepto, setConcepto] = useState('');
  const [monto, setMonto] = useState('');
  const [montoTocado, setMontoTocado] = useState(false);
  const [cobro, setCobro] = useState('ahora');
  const [cobrado, setCobrado] = useState('');
  const [medio, setMedio] = useState('efectivo');
  const [msj, setMsj] = useState('');
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);
  if (!db.tieneDerechos || db.rol !== 'tesorero') return null;
  const vc = valorCapita(db) || 0;
  const aranceles = (db.aranceles || []).filter((a) => !NO_POR_HERMANO.has(a.concepto))
    .sort((a, b) => a.concepto.localeCompare(b.concepto, 'es'));
  const derecho = DERECHOS.find(([, et]) => normal(et) === normal(concepto));
  const arancel = aranceles.find((a) => normal(a.concepto) === normal(concepto));
  const sugerido = derecho ? derecho[2] * vc : arancel ? arancel.monto : 0;
  const importe = aNumero(monto);
  const pendientes = db.cargos.filter((c) => c.personaId === p.id && !c.periodo && cargoVigente(db, c)
    && pendienteDeCargo(db, c) > 1e-6);
  const escribirConcepto = (v) => {
    setConcepto(v); setError(''); setMsj('');
    const d = DERECHOS.find(([, et]) => normal(et) === normal(v));
    const a = aranceles.find((x) => normal(x.concepto) === normal(v));
    if (!montoTocado && (d || a)) setMonto(String(d ? d[2] * vc : a.monto));
  };
  const guardar = async (ev) => {
    ev.preventDefault();
    if (!concepto.trim()) return setError('Escribí el concepto.');
    if (!importe) return setError('Indicá el importe.');
    const cob = cobro === 'ahora' ? (aNumero(cobrado) || importe) : null;
    if (cob != null && cob > importe) return setError('Lo cobrado no puede superar el importe.');
    // Derecho en cápitas solo si se respetó el importe sugerido (queda congelado a la cápita de hoy)
    const enCapitas = derecho && importe === derecho[2] * vc;
    setGuardando(true);
    try {
      await hacer('registrarCargo', {
        personaId: p.id,
        concepto: derecho ? derecho[0] : arancel ? 'arancel' : 'otro',
        detalle: derecho ? derecho[1] : concepto.trim(),
        capitas: enCapitas ? derecho[2] : 1,
        valor: enCapitas ? vc : importe,
        cobrado: cob, medio,
      });
      setError(''); setConcepto(''); setMonto(''); setMontoTocado(false); setCobrado('');
      setMsj(cob != null ? `Registrado y cobrado (${pesos(cob)}). El recibo queda en «Mis pagos» del hermano.`
        : 'Registrado como deuda: el hermano lo ve en su cuenta.');
    } catch (err) { setError(err.message); } finally { setGuardando(false); }
  };
  return (
    <form className="mini" onSubmit={guardar}>
      <h3>Otros cobros y cargos</h3>
      <p className="fila-sub">Derechos, aranceles, diploma, mandil… Escribí el concepto y el importe.</p>
      {pendientes.length > 0 && (
        <ul className="pendientes-ld">
          {pendientes.map((c) => (
            <li key={c.id}><span>{etiquetaCargo(c)}</span>
              <strong>{pesos(Math.round(pendienteDeCargo(db, c) * (c.valorCongelado || vc)))} pendiente</strong></li>
          ))}
        </ul>
      )}
      <input aria-label="Concepto" list={`conceptos-${p.id}`} placeholder="Concepto (por ejemplo, Diploma)" value={concepto}
        onChange={(ev) => escribirConcepto(ev.target.value)} />
      <datalist id={`conceptos-${p.id}`}>
        {DERECHOS.map(([k, et]) => <option key={k} value={et} />)}
        {aranceles.map((a) => <option key={a.concepto} value={a.concepto} />)}
        <option value="Diploma" />
      </datalist>
      <div className="campo-pesos"><span aria-hidden="true">$</span>
        <input aria-label="Importe" inputMode="numeric" placeholder="Importe" value={monto}
          onChange={(ev) => { setMonto(ev.target.value); setMontoTocado(true); }} />
      </div>
      {derecho && (
        <p className="fila-sub">Sugerido: {derecho[2]} cápitas × {pesos(vc)} = {pesos(derecho[2] * vc)}
          {importe === derecho[2] * vc ? ', congelado a ese valor.' : '. Va el importe que escribiste.'}</p>
      )}
      {arancel && (
        <p className={`fila-sub ${arancel.vigenteHasta && arancel.vigenteHasta < db.hoy ? 'marca' : ''}`}>
          Último valor cargado de la Gran Logia: {pesos(arancel.monto)}
          {arancel.vigenteHasta ? ` (vigente hasta el ${fecha(arancel.vigenteHasta)})` : ''}.</p>
      )}
      {concepto.trim() && importe > 0 && (
        <>
          <div className="segmento">
            {[['ahora', 'Lo pagó ahora'], ['deuda', 'Queda como deuda']].map(([k, et]) => (
              <label key={k} className={cobro === k ? 'activo' : ''}>
                <input type="radio" name={`cobro-${p.id}`} value={k} checked={cobro === k} onChange={() => setCobro(k)} />{et}
              </label>
            ))}
          </div>
          {cobro === 'ahora' && (
            <div className="en-linea">
              <select aria-label="Medio" value={medio} onChange={(ev) => setMedio(ev.target.value)}>
                <option value="efectivo">Efectivo</option>
                <option value="transferencia">Transferencia</option>
                <option value="billetera">Billetera</option>
              </select>
              <div className="campo-pesos"><span aria-hidden="true">$</span>
                <input aria-label="Monto cobrado" inputMode="numeric" placeholder={String(importe)} value={cobrado}
                  onChange={(ev) => setCobrado(ev.target.value)} />
              </div>
            </div>
          )}
          <button className="btn" type="submit" disabled={guardando}>{guardando ? 'Guardando…' : 'Registrar'}</button>
        </>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      {msj && <p className="ok" role="status">{msj}</p>}
    </form>
  );
}

// Capitación diferencial: períodos en los que el hermano paga la cápita de otra categoría (menor de 25, estudios superiores)
function CapitacionDeLaFicha({ db, p }) {
  const [nuevo, setNuevo] = useState(null);
  const [anulando, setAnulando] = useState(null);
  const [motivo, setMotivo] = useState('');
  const [msj, setMsj] = useState('');
  const [error, setError] = useState('');
  if (!db.tieneCategorias || (db.rol !== 'tesorero' && db.rol !== 'revisor') || p.condicion === 'exenta') return null;
  const periodos = (db.capitacionEspecial || []).filter((c) => c.personaId === p.id).sort((a, b) => b.desde.localeCompare(a.desde));
  const hoyCat = categoriaDe(db, p.id, db.hoy);
  const puede = db.rol === 'tesorero';
  const tieneValor = (cat) => cat === 'normal' || (db.valoresCategoria?.[cat] || []).some(([d]) => d <= db.hoy.slice(0, 7));
  const guardar = async (ev) => {
    ev.preventDefault();
    if (!nuevo.desde) return setError('Indicá desde qué mes.');
    if (nuevo.hasta && nuevo.hasta < nuevo.desde) return setError('El «hasta» no puede ser anterior al «desde».');
    try {
      await hacer('registrarCategoria', { personaId: p.id, categoria: nuevo.categoria, desde: nuevo.desde,
        hasta: nuevo.hasta || null, nota: nuevo.nota });
      setError(''); setNuevo(null);
      setMsj(`Desde ${periodoLargo(nuevo.desde)} paga la cápita de ${CATEGORIAS[nuevo.categoria].toLowerCase()}.`);
    } catch (err) { setError(err.message); }
  };
  const anular = async (c) => {
    if (!motivo.trim()) return setError('Escribí el motivo.');
    try {
      await hacer('anularCategoria', c.id, motivo);
      setAnulando(null); setError(''); setMsj('Período anulado: esos meses vuelven a la cápita normal.');
    } catch (err) { setError(err.message); }
  };
  return (
    <div className="mini">
      <h3>Capitación</h3>
      <p className="fila-sub">Hoy paga: <strong>{CATEGORIAS[hoyCat]}</strong> · {pesos(valorCapita(db, db.hoy, hoyCat) || 0)} por cápita</p>
      {periodos.length > 0 && (
        <ul className="pagos-ficha">
          {periodos.map((c) => (
            <li key={c.id}>
              <p className="fila-titulo">{CATEGORIAS[c.categoria]}</p>
              <p className="fila-sub">Desde {periodoLargo(c.desde)}{c.hasta ? ` hasta ${periodoLargo(c.hasta)} inclusive` : ', sin fecha de fin'}
                {c.nota ? ` · ${c.nota}` : ''}</p>
              {puede && anulando !== c.id && (
                <button type="button" className="enlace anular-enlace" onClick={() => { setAnulando(c.id); setMotivo(''); setMsj(''); }}>
                  Anular</button>
              )}
              {anulando === c.id && (
                <div className="anular">
                  <input aria-label="Motivo" placeholder="Motivo (obligatorio)" value={motivo} onChange={(ev) => setMotivo(ev.target.value)} />
                  <div className="acciones">
                    <button type="button" className="btn peligro" onClick={() => anular(c)}>Anular período</button>
                    <button type="button" className="btn secundario" onClick={() => setAnulando(null)}>Cancelar</button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {puede && !nuevo && (
        <button type="button" className="btn secundario"
          onClick={() => { setNuevo({ categoria: 'menor_25', desde: db.hoy.slice(0, 7), hasta: '', nota: '' }); setMsj(''); setError(''); }}>
          Capitación diferencial</button>
      )}
      {puede && nuevo && (
        <form className="prestamo-nuevo" onSubmit={guardar}>
          <select aria-label="Categoría" value={nuevo.categoria} onChange={(ev) => setNuevo({ ...nuevo, categoria: ev.target.value })}>
            <option value="menor_25">Menor de 25 años</option>
            <option value="estudios_superiores">Estudios superiores</option>
          </select>
          <div className="en-linea">
            <div>
              <label className="et" htmlFor={`cap-desde-${p.id}`}>Desde</label>
              <input id={`cap-desde-${p.id}`} type="month" value={nuevo.desde} onChange={(ev) => setNuevo({ ...nuevo, desde: ev.target.value })} />
            </div>
            <div>
              <label className="et" htmlFor={`cap-hasta-${p.id}`}>Hasta (opcional)</label>
              <input id={`cap-hasta-${p.id}`} type="month" value={nuevo.hasta} onChange={(ev) => setNuevo({ ...nuevo, hasta: ev.target.value })} />
            </div>
          </div>
          <p className="fila-sub">
            {tieneValor(nuevo.categoria)
              ? `Paga ${pesos(valorCapita(db, db.hoy, nuevo.categoria))} por cápita. `
              : 'Todavía no cargaste el valor de esta categoría (Tesoro → Valor de la cápita): mientras tanto se cobra la normal. '}
            La deuda se sigue contando en cápitas; las de esos meses se cobran al valor de su categoría y, después del «hasta»,
            vuelve a la cápita normal.</p>
          <input aria-label="Nota" placeholder="Nota (opcional): por ejemplo, cumple 25 en marzo de 2028" value={nuevo.nota}
            onChange={(ev) => setNuevo({ ...nuevo, nota: ev.target.value })} />
          <div className="acciones">
            <button className="btn" type="submit">Guardar</button>
            <button type="button" className="btn secundario" onClick={() => setNuevo(null)}>Cancelar</button>
          </div>
        </form>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      {msj && <p className="ok" role="status">{msj}</p>}
    </div>
  );
}

// Préstamos (se devuelven en cuotas mensuales) y ayudas (no se devuelven). Solo los ven tesorero y revisor.
function PrestamosDeLaFicha({ db, p }) {
  const [a, m] = db.hoy.split('-').map(Number);
  const proximoMes = m === 12 ? `${a + 1}-01` : `${a}-${String(m + 1).padStart(2, '0')}`;
  const vacio = { tipo: 'prestamo', monto: '', fecha: db.hoy, medio: 'efectivo', cuotas: '6', primeraCuota: proximoMes, detalle: '' };
  const [nuevo, setNuevo] = useState(null);
  const [devolviendo, setDevolviendo] = useState(null);
  const [dev, setDev] = useState({ monto: '', medio: 'efectivo', fecha: db.hoy });
  const [msj, setMsj] = useState('');
  const [error, setError] = useState('');
  if (!db.tienePrestamos || (db.rol !== 'tesorero' && db.rol !== 'revisor')) return null;
  const propios = (db.prestamos || []).filter((x) => x.personaId === p.id).sort((x, y) => y.fecha.localeCompare(x.fecha));
  const puede = db.rol === 'tesorero';
  const campo = (k) => (ev) => setNuevo({ ...nuevo, [k]: ev.target.value });
  const montoNuevo = nuevo ? aNumero(nuevo.monto) : 0;
  const cuotasNuevo = nuevo ? Number(nuevo.cuotas) || 0 : 0;
  const guardar = async (ev) => {
    ev.preventDefault();
    if (!montoNuevo) return setError('Indicá el monto.');
    if (nuevo.tipo === 'prestamo' && !(cuotasNuevo >= 1 && cuotasNuevo <= 60)) return setError('Indicá entre 1 y 60 cuotas.');
    try {
      await hacer('registrarPrestamo', { personaId: p.id, tipo: nuevo.tipo, monto: montoNuevo, fecha: nuevo.fecha,
        medio: nuevo.medio, cuotas: cuotasNuevo, primeraCuota: nuevo.primeraCuota, detalle: nuevo.detalle });
      setNuevo(null); setError('');
      setMsj(nuevo.tipo === 'prestamo'
        ? `Préstamo registrado: ${cuotasNuevo} ${cuotasNuevo === 1 ? 'cuota' : 'cuotas'} de ${pesos(Math.round(montoNuevo / cuotasNuevo))} desde ${periodoLargo(nuevo.primeraCuota)}.`
        : 'Ayuda registrada.');
    } catch (err) { setError(err.message); }
  };
  const abrirDevolucion = (pr) => {
    const e = estadoPrestamo(db, pr);
    setDevolviendo(pr.id); setDev({ monto: String(Math.min(e.cuota, e.saldo)), medio: 'efectivo', fecha: db.hoy });
    setError(''); setMsj('');
  };
  const devolver = async (pr) => {
    const monto = aNumero(dev.monto);
    if (!monto) return setError('Indicá el monto devuelto.');
    try {
      await hacer('registrarDevolucion', { prestamoId: pr.id, monto, fecha: dev.fecha, medio: dev.medio });
      setDevolviendo(null); setError(''); setMsj(`Devolución de ${pesos(monto)} registrada.`);
    } catch (err) { setError(err.message); }
  };
  if (!propios.length && !puede) return null;
  return (
    <div className="mini">
      <h3>Préstamos y ayudas</h3>
      <p className="fila-sub">Solo los ven el tesorero y el revisor.</p>
      {propios.length > 0 && (
        <ul className="pagos-ficha">
          {propios.map((pr) => {
            const e = estadoPrestamo(db, pr);
            return (
              <li key={pr.id}>
                <div className="fila-plana">
                  <div>
                    <p className="fila-titulo">{pr.tipo === 'prestamo' ? 'Préstamo' : 'Ayuda'} · {fecha(pr.fecha)}</p>
                    <p className="fila-sub">
                      {pr.tipo === 'prestamo'
                        ? `${pr.cuotas} ${pr.cuotas === 1 ? 'cuota' : 'cuotas'} de ${pesos(e.cuota)} desde ${periodoLargo(pr.primeraCuota)} · devolvió ${pesos(e.devuelto)}`
                        : 'No se devuelve'}
                      {pr.detalle ? ` · ${pr.detalle}` : ''}
                    </p>
                    {pr.tipo === 'prestamo' && (
                      <p className="fila-sub">{e.saldo <= 0 ? <strong>Devuelto completo</strong>
                        : <>Falta <strong>{pesos(e.saldo)}</strong>{e.atrasado > 0
                          ? <span className="marca"> · atrasado {pesos(e.atrasado)}</span> : ' · al día'}</>}</p>
                    )}
                  </div>
                  <p className="monto">{pesos(pr.monto)}</p>
                </div>
                {puede && pr.tipo === 'prestamo' && e.saldo > 0 && devolviendo !== pr.id && (
                  <button type="button" className="enlace anular-enlace" onClick={() => abrirDevolucion(pr)}>Registrar devolución</button>
                )}
                {devolviendo === pr.id && (
                  <div className="anular">
                    <div className="en-linea">
                      <div className="campo-pesos"><span aria-hidden="true">$</span>
                        <input aria-label="Monto devuelto" inputMode="numeric" value={dev.monto}
                          onChange={(ev) => setDev({ ...dev, monto: ev.target.value })} />
                      </div>
                      <select aria-label="Medio de la devolución" value={dev.medio} onChange={(ev) => setDev({ ...dev, medio: ev.target.value })}>
                        <option value="efectivo">Efectivo</option>
                        <option value="transferencia">Transferencia</option>
                        <option value="billetera">Billetera</option>
                      </select>
                    </div>
                    <input aria-label="Fecha de la devolución" type="date" value={dev.fecha} onChange={(ev) => setDev({ ...dev, fecha: ev.target.value })} />
                    <div className="acciones">
                      <button type="button" className="btn" onClick={() => devolver(pr)}>Registrar</button>
                      <button type="button" className="btn secundario" onClick={() => setDevolviendo(null)}>Cancelar</button>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {puede && !nuevo && (
        <button type="button" className="btn secundario" onClick={() => { setNuevo(vacio); setMsj(''); setError(''); }}>
          Nuevo préstamo o ayuda</button>
      )}
      {puede && nuevo && (
        <form className="prestamo-nuevo" onSubmit={guardar}>
          <div className="segmento">
            {[['prestamo', 'Préstamo (se devuelve)'], ['ayuda', 'Ayuda (no se devuelve)']].map(([k, et]) => (
              <label key={k} className={nuevo.tipo === k ? 'activo' : ''}>
                <input type="radio" name={`tipo-pr-${p.id}`} value={k} checked={nuevo.tipo === k} onChange={campo('tipo')} />{et}
              </label>
            ))}
          </div>
          <div className="en-linea">
            <div className="campo-pesos"><span aria-hidden="true">$</span>
              <input aria-label="Monto entregado" inputMode="numeric" placeholder="Monto" value={nuevo.monto} onChange={campo('monto')} />
            </div>
            <select aria-label="Cómo se entregó" value={nuevo.medio} onChange={campo('medio')}>
              <option value="efectivo">Efectivo</option>
              <option value="transferencia">Transferencia</option>
              <option value="billetera">Billetera</option>
            </select>
          </div>
          <label className="et" htmlFor={`pr-fecha-${p.id}`}>Fecha de entrega</label>
          <input id={`pr-fecha-${p.id}`} type="date" value={nuevo.fecha} onChange={campo('fecha')} />
          {nuevo.tipo === 'prestamo' && (
            <>
              <div className="en-linea">
                <div>
                  <label className="et" htmlFor={`pr-cuotas-${p.id}`}>Cuotas</label>
                  <input id={`pr-cuotas-${p.id}`} inputMode="numeric" value={nuevo.cuotas} onChange={campo('cuotas')} />
                </div>
                <div>
                  <label className="et" htmlFor={`pr-desde-${p.id}`}>Primera cuota</label>
                  <input id={`pr-desde-${p.id}`} type="month" value={nuevo.primeraCuota} onChange={campo('primeraCuota')} />
                </div>
              </div>
              {montoNuevo > 0 && cuotasNuevo >= 1 && (
                <p className="fila-sub">{cuotasNuevo} {cuotasNuevo === 1 ? 'cuota' : 'cuotas'} de {pesos(Math.round(montoNuevo / cuotasNuevo))}
                  {nuevo.primeraCuota ? `, desde ${periodoLargo(nuevo.primeraCuota)}` : ''}.</p>
              )}
            </>
          )}
          <input aria-label="Detalle" placeholder="Detalle (opcional): acta, tenida en que se aprobó…" value={nuevo.detalle}
            onChange={campo('detalle')} />
          <div className="acciones">
            <button className="btn" type="submit">Registrar</button>
            <button type="button" className="btn secundario" onClick={() => setNuevo(null)}>Cancelar</button>
          </div>
        </form>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      {msj && <p className="ok" role="status">{msj}</p>}
    </div>
  );
}

function PagosDeLaFicha({ db, p }) {
  const [anulando, setAnulando] = useState(null);
  const [motivo, setMotivo] = useState('');
  const [msj, setMsj] = useState('');
  const [error, setError] = useState('');
  const [verTodos, setVerTodos] = useState(false);
  const pagos = db.pagos.filter((x) => x.personaId === p.id && x.estado !== 'pendiente')
    .sort((a, b) => b.fecha.localeCompare(a.fecha) || (b.recibo || 0) - (a.recibo || 0));
  // Repetidos: mismo día, monto y medio que otro aprobado; se marca el de recibo más nuevo
  const repetidos = new Set();
  const vistos = new Set();
  pagos.filter((x) => x.estado === 'aprobado').sort((a, b) => (a.recibo || 0) - (b.recibo || 0)).forEach((x) => {
    const clave = `${x.fecha}|${x.monto}|${x.medio}`;
    if (vistos.has(clave)) repetidos.add(x.id); else vistos.add(clave);
  });
  if (!pagos.length) return null;
  const puede = (db.rol === 'tesorero' && p.userId !== db.userId)
    || (db.rol === 'revisor' && p.userId && rolActivo(db, p.userId, 'tesorero'));
  const lista = verTodos ? pagos : pagos.slice(0, 5);
  const abrir = (x) => {
    setAnulando(x.id); setMotivo(repetidos.has(x.id) ? 'Aprobado dos veces' : ''); setError(''); setMsj('');
  };
  const anular = async (x) => {
    if (!motivo.trim()) return setError('Escribí el motivo de la anulación.');
    try {
      await hacer('anularPago', x.id, motivo);
      setAnulando(null); setError('');
      setMsj(`Pago anulado.${x.recibo ? ` El recibo N.º ${x.recibo} queda sin efecto.` : ''} La cuenta ya quedó corregida${p.userId ? ' y al hermano le llega un aviso' : ''}.`);
    } catch (err) { setError(err.message); }
  };
  return (
    <div className="mini">
      <h3>Pagos</h3>
      {repetidos.size > 0 && (
        <p className="fila-sub marca">{repetidos.size === 1 ? 'Un pago parece repetido' : `${repetidos.size} pagos parecen repetidos`}: mismo
          día, monto y medio que otro ya aprobado.</p>
      )}
      <ul className="pagos-ficha">
        {lista.map((x) => (
          <li key={x.id}>
            <div className="fila-plana">
              <div>
                <p className="fila-titulo">{fecha(x.fecha)} · {MEDIOS[x.medio]}{x.recibo ? ` · Recibo ${x.recibo}` : ''}</p>
                <p className="fila-sub">
                  <span className={`chip ${x.estado}`}>{ESTADO_PAGO[x.estado]}</span>
                  {repetidos.has(x.id) && <span className="marca"> ¿Repetido?</span>}
                  {x.estado !== 'aprobado' && x.motivo ? ` ${x.motivo}` : ''}
                </p>
              </div>
              <p className="monto">{pesos(x.monto)}</p>
            </div>
            {puede && x.estado === 'aprobado' && anulando !== x.id && (
              <button className="enlace anular-enlace" onClick={() => abrir(x)}>Anular este pago</button>
            )}
            {anulando === x.id && (
              <div className="anular">
                <p className="fila-sub">No se borra: queda anulado con el motivo{x.recibo ? ', su recibo queda sin efecto' : ''} y lo
                  que cubría vuelve a la cuenta del hermano.</p>
                <input aria-label="Motivo de la anulación" placeholder="Motivo (obligatorio)" value={motivo}
                  onChange={(ev) => setMotivo(ev.target.value)} />
                <div className="acciones">
                  <button className="btn peligro" onClick={() => anular(x)}>Anular el pago</button>
                  <button className="btn secundario" onClick={() => setAnulando(null)}>Cancelar</button>
                </div>
              </div>
            )}
          </li>
        ))}
      </ul>
      {pagos.length > 5 && !verTodos && (
        <button className="enlace" onClick={() => setVerTodos(true)}>Ver los {pagos.length} pagos</button>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      {msj && <p className="ok" role="status">{msj}</p>}
    </div>
  );
}

export function Ficha({ personaId, onCerrar }) {
  const db = useBase();
  const p = db.personas.find((x) => x.id === personaId);
  const e = estadoCuenta(db, personaId);
  const [monto, setMonto] = useState(String(e.deudaHoy || ''));
  const [estado, setEstado] = useState(p.estado === 'candidato' ? 'candidato' : p.estado);
  const [motivo, setMotivo] = useState('');
  const [desde, setDesde] = useState(p.estadoDesde || db.hoy);
  const elegirEstado = (v) => { setEstado(v); setDesde(v === p.estado ? (p.estadoDesde || db.hoy) : db.hoy); };
  // Con la baja, las cápitas de los meses posteriores a la fecha dejan de contar (la del mes de la baja sigue)
  const dejanDeContar = estado === 'baja' ? db.cargos.filter((c) => c.personaId === personaId && c.periodo
    && `${c.periodo}-01` > desde && !c.anulado && pendienteDeCargo(db, c) > 1e-6) : [];
  const cambiaFecha = estado !== 'activo' && estado === p.estado && desde !== p.estadoDesde;
  const [msj, setMsj] = useState('');
  const [error, setError] = useState('');

  const cobrar = async (ev) => {
    ev.preventDefault();
    const n = Math.round(Number(String(monto).replace(/\D/g, '')));
    if (!n) return setError('Indicá el monto recibido.');
    try {
      const pago = await hacer('cobrarEfectivo', personaId, n);
      setError(''); setMsj(`Cobro registrado. Recibo N.º ${pago.recibo}: el hermano lo ve en «Mis pagos».`); setMonto('');
    } catch (err) { setError(err.message); }
  };
  const [confirmar, setConfirmar] = useState(null);
  const cambiarRol = async (rol, dar) => {
    if (confirmar !== rol) { setConfirmar(rol); setMsj(''); setError(''); return; }
    setConfirmar(null);
    if (!dar && rol === 'admin' && p.userId === db.userId
      && !db.roles.some((r) => r.rol === 'admin' && r.userId !== db.userId && rolActivo(db, r.userId, 'admin'))) {
      return setError('Sos el único administrador: antes de quitarte el rol, dáselo a otro hermano.');
    }
    try {
      await hacer(dar ? 'darRol' : 'quitarRol', p.userId, rol);
      setError(''); setMsj(dar ? 'Acceso dado. Lo ve la próxima vez que abra la app.' : 'Acceso quitado. Queda registrado hasta ayer.');
    } catch (err) { setError(err.message); }
  };
  const registrarIniciacion = async () => {
    try { await hacer('iniciar', personaId); setError(''); setMsj('Iniciación registrada: ya figura como Aprendiz y paga cápita desde el mes que viene.'); }
    catch (err) { setError(err.message); }
  };
  const guardarEstado = async (ev) => {
    ev.preventDefault();
    if (estado !== 'activo' && !desde) return setError('Indicá la fecha.');
    try {
      await hacer('cambiarEstado', personaId, estado, estado === p.estado ? (motivo || p.motivoEstado) : motivo,
        estado === 'activo' ? null : desde);
      setError('');
      setMsj(estado === 'baja' ? `Baja registrada desde el ${fecha(desde)}: no genera deuda después de esa fecha.`
        : 'Estado actualizado.');
    } catch (err) { setError(err.message); }
  };

  return (
    <Dialogo titulo={nombreCorto(p)} onCerrar={onCerrar}>
      <p className="sub">{GRADOS[p.grado]} · {p.estado === 'activo' ? 'Activo' : p.estado.charAt(0).toUpperCase() + p.estado.slice(1)}
        {p.motivoEstado ? ` (${p.motivoEstado}, desde ${fecha(p.estadoDesde)})` : ''}{p.nota ? ` · ${p.nota}` : ''}
        {p.estado !== 'candidato' && (p.userId ? ' · Usa la app' : ' · Todavía no entró a la app')}</p>
      <div className="cifras dos">
        <div><p className="cifra-et">Debe hoy</p><p className={`cifra-val ${e.deudaHoy ? 'debe' : ''}`}>{pesos(e.deudaHoy)}</p></div>
        <div><p className="cifra-et">{e.derechosPesos ? 'Derechos pendientes' : 'A favor'}</p>
          <p className="cifra-val">{pesos(e.derechosPesos || e.saldoAFavor)}</p></div>
      </div>
      {p.estado !== 'candidato' && p.condicion !== 'exenta' && <GrillaAnio db={db} personaId={personaId} />}
      <form className="mini" onSubmit={cobrar}>
        <h3>Cobro en efectivo</h3>
        <div className="en-linea">
          <div className="campo-pesos"><span aria-hidden="true">$</span>
            <input aria-label="Monto en efectivo" inputMode="numeric" value={monto} onChange={(ev) => setMonto(ev.target.value)} />
          </div>
          <button className="btn" type="submit">Registrar</button>
        </div>
      </form>
      <CapitacionDeLaFicha db={db} p={p} />
      <DerechosDeLaFicha db={db} p={p} />
      <PagosDeLaFicha db={db} p={p} />
      <PrestamosDeLaFicha db={db} p={p} />
      {db.esAdmin && p.estado !== 'candidato' && (
        <div className="mini">
          <h3>Accesos en la app</h3>
          {!p.userId ? (
            <p className="fila-sub">Todavía no entró a la app. Los accesos se le dan después de su primer ingreso.</p>
          ) : (
            <ul className="accesos">
              {ROLES_APP.map(([rol, et, desc]) => {
                const activo = rolActivo(db, p.userId, rol);
                return (
                  <li key={rol}>
                    <div>
                      <p className="fila-titulo">{et}</p>
                      <p className="fila-sub">{confirmar === rol ? (activo ? '¿Seguro que se lo quitás?' : `¿Seguro? ${desc}`) : activo ? `Desde el ${fecha(activo.desde)}` : desc}</p>
                    </div>
                    <button className={`btn ${activo ? 'secundario' : ''}`} onClick={() => cambiarRol(rol, !activo)}>
                      {confirmar === rol ? 'Confirmar' : activo ? 'Quitar' : 'Dar'}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
      {p.estado === 'candidato' && (
        <div className="mini">
          <h3>Iniciación</h3>
          <p className="fila-sub">Cuando se inicie, pasa a Aprendiz. Lo que le falte de la iniciación sigue a su valor congelado.</p>
          <button className="btn secundario" onClick={registrarIniciacion}>Registrar iniciación</button>
        </div>
      )}
      {p.estado !== 'candidato' && (
        <form className="mini" onSubmit={guardarEstado}>
          <h3>Estado en la logia</h3>
          <select aria-label="Estado" value={estado} onChange={(ev) => elegirEstado(ev.target.value)}>
            <option value="activo">Activo</option>
            <option value="suspendido">Suspendido (deja de generar cápitas)</option>
            <option value="baja">Baja: renuncia, expulsión, pase (pierde el acceso)</option>
          </select>
          {estado !== 'activo' && estado !== p.estado && (
            <input aria-label="Motivo" placeholder="Motivo (obligatorio)" value={motivo} onChange={(ev) => setMotivo(ev.target.value)} />
          )}
          {estado !== 'activo' && (
            <>
              <label className="et" htmlFor="f-desde">{estado === 'baja' ? 'Fecha de la baja' : 'Suspendido desde'}</label>
              <input id="f-desde" type="date" value={desde} onChange={(ev) => setDesde(ev.target.value)} />
            </>
          )}
          {estado === 'baja' && desde && (
            <p className="fila-sub">
              {dejanDeContar.length
                ? `Deja de deber ${dejanDeContar.length === 1 ? 'la cápita' : 'las cápitas'} de ${dejanDeContar
                  .sort((a, b) => a.periodo.localeCompare(b.periodo)).map((c) => periodoLargo(c.periodo)).join(', ')
                  .replace(/, ([^,]*)$/, ' y $1')}. `
                : 'No tiene cápitas pendientes posteriores a esa fecha. '}
              La del mes de la baja sigue contando. Si después corregís la fecha, la cuenta se recalcula sola.
            </p>
          )}
          <button className="btn secundario" type="submit" disabled={estado === p.estado && !cambiaFecha}>
            {cambiaFecha ? 'Guardar la fecha' : 'Guardar estado'}</button>
        </form>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      {msj && <p className="ok" role="status">{msj}</p>}
    </Dialogo>
  );
}

function ValorCapita() {
  const db = useBase();
  const [a, m] = db.hoy.split('-').map(Number);
  const proximo = m === 12 ? `${a + 1}-01` : `${a}-${String(m + 1).padStart(2, '0')}`;
  const [periodo, setPeriodo] = useState(proximo);
  const [monto, setMonto] = useState('');
  const [categoria, setCategoria] = useState('normal');
  const [error, setError] = useState('');
  const [aviso, mostrar] = useAviso();
  const lista = categoria === 'normal' ? db.valores : (db.valoresCategoria?.[categoria] || []);
  const guardar = async (ev) => {
    ev.preventDefault();
    const n = Math.round(Number(String(monto).replace(/\D/g, '')));
    if (!/^\d{4}-\d{2}$/.test(periodo) || periodo < db.hoy.slice(0, 7)) return setError('Elegí este mes o uno que venga.');
    if (!n) return setError('Indicá el valor nuevo de la cápita.');
    try {
      await hacer('guardarValor', { periodo, monto: n, categoria });
      setError(''); setMonto('');
      mostrar(`Guardado: desde ${periodoLargo(periodo)} la cápita${categoria === 'normal' ? '' : ` (${CATEGORIAS[categoria].toLowerCase()})`} vale ${pesos(n)}. Les llega el aviso a quienes la pagan.`);
    } catch (err) { setError(err.message); }
  };
  return (
    <form className="mini" onSubmit={guardar}>
      <h3>Valor de la cápita</h3>
      {db.tieneCategorias && (
        <select aria-label="Categoría" value={categoria} onChange={(ev) => setCategoria(ev.target.value)}>
          {Object.entries(CATEGORIAS).map(([k, et]) => <option key={k} value={k}>{et}</option>)}
        </select>
      )}
      {categoria !== 'normal' && !lista.length && (
        <p className="fila-sub">Todavía no tiene valor propio: mientras tanto se cobra la cápita normal.</p>
      )}
      <ul className="valores">
        {[...lista].reverse().slice(0, 3).map(([d, v]) => (
          <li key={d}><span>Desde {periodoLargo(d)}</span><strong>{pesos(v)}</strong></li>
        ))}
      </ul>
      <div className="en-linea">
        <input aria-label="Desde el mes" type="month" value={periodo} min={db.hoy.slice(0, 7)} onChange={(ev) => setPeriodo(ev.target.value)} />
        <div className="campo-pesos"><span aria-hidden="true">$</span>
          <input aria-label="Valor nuevo" inputMode="numeric" value={monto} onChange={(ev) => setMonto(ev.target.value)} />
        </div>
      </div>
      <p className="ayuda">Al guardar, los que pagan esa cápita reciben el aviso del valor nuevo.</p>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="btn" type="submit">Guardar valor nuevo</button>
      <Aviso texto={aviso} />
    </form>
  );
}

function DatosParaPagar() {
  const db = useBase();
  const a = db.ajustes;
  const [f, setF] = useState({ ...a });
  const [aviso, mostrar] = useAviso();
  const [error, setError] = useState('');
  const campo = (k) => (ev) => setF({ ...f, [k]: ev.target.value });
  const guardar = async (ev) => {
    ev.preventDefault();
    const diaDesde = Number(f.diaDesde); const diaHasta = Number(f.diaHasta);
    if (!(diaDesde >= 1 && diaHasta <= 31 && diaHasta >= diaDesde)) return setError('Revisá los días: del 1 al 31, y el segundo no puede ser anterior al primero.');
    const cvu = String(f.cvu || '').replace(/\s/g, '');
    if (cvu && !/^\d{22}$/.test(cvu)) return setError('El CVU o CBU tiene 22 números.');
    if (/\s/.test(String(f.alias || '').trim())) return setError('El alias no lleva espacios.');
    const mailT = String(f.mailTesoreria || '').trim();
    if (mailT && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(mailT)) return setError('El mail de la tesorería no parece válido.');
    try {
      await hacer('guardarAjustes', { ...f, diaDesde, diaHasta, cvu, alias: String(f.alias || '').trim() });
      setError(''); mostrar('Guardado. Los hermanos ya ven los datos nuevos.');
    } catch (err) { setError(err.message); }
  };
  return (
    <form className="mini" onSubmit={guardar}>
      <h3>Lo que ven los hermanos para pagar</h3>
      <div className="en-linea dias">
        <label htmlFor="dia-desde">Pagan del día</label>
        <input id="dia-desde" inputMode="numeric" value={f.diaDesde} onChange={campo('diaDesde')} />
        <label htmlFor="dia-hasta">al</label>
        <input id="dia-hasta" inputMode="numeric" value={f.diaHasta} onChange={campo('diaHasta')} />
        <span>de cada mes</span>
      </div>
      <label className="et" htmlFor="aj-billetera">Billetera o banco</label>
      <input id="aj-billetera" value={f.billetera} onChange={campo('billetera')} />
      <label className="et" htmlFor="aj-titular">Titular de la cuenta</label>
      <input id="aj-titular" value={f.titular} onChange={campo('titular')} />
      <label className="et" htmlFor="aj-alias">Alias</label>
      <input id="aj-alias" value={f.alias} onChange={campo('alias')} autoCapitalize="off" />
      <label className="et" htmlFor="aj-cvu">CVU o CBU <span className="opcional">(22 números)</span></label>
      <input id="aj-cvu" inputMode="numeric" value={f.cvu} onChange={campo('cvu')} />
      <label className="et" htmlFor="aj-efectivo">Pago en efectivo: dónde y a quién</label>
      <textarea id="aj-efectivo" rows="2" value={f.efectivo} onChange={campo('efectivo')} />
      <label className="et" htmlFor="aj-nota">Aclaración para todos <span className="opcional">(opcional)</span></label>
      <textarea id="aj-nota" rows="2" value={f.nota} onChange={campo('nota')} />
      {a.tieneAvisos && (
        <>
          <label className="et" htmlFor="aj-avisos">Avisos por mail</label>
          <select id="aj-avisos" value={f.avisosMail} onChange={campo('avisosMail')}>
            <option value="no">Apagados (los avisos se ven solo dentro de la app)</option>
            <option value="usuarios">Solo a quienes ya usan la app</option>
            <option value="todos">A todos los del padrón</option>
          </select>
        </>
      )}
      {a.tieneSolicitudes && (
        <>
          <label className="et" htmlFor="aj-mail-t">Mail de la tesorería <span className="opcional">(recibe los pedidos de libre deuda)</span></label>
          <input id="aj-mail-t" type="email" inputMode="email" autoCapitalize="off" value={f.mailTesoreria}
            onChange={campo('mailTesoreria')} />
        </>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      <button className="btn" type="submit">Guardar</button>
      <Aviso texto={aviso} />
    </form>
  );
}

// Planilla .xlsx: la librería se carga recién al tocar el botón, así la app no se hace más pesada
async function descargarPlanilla(db) {
  const [{ default: ExcelJS }, { armarPlanilla, nombreArchivo }] = await Promise.all([
    import('exceljs'), import('./datos/planilla.js')]);
  const buffer = await armarPlanilla(db, ExcelJS).xlsx.writeBuffer();
  const archivo = new File([buffer], nombreArchivo(db),
    { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  // En el celular se abre el menú de compartir (guardar en Archivos, Drive, mandar por WhatsApp…)
  if (/Android|iPhone|iPad/i.test(navigator.userAgent) && navigator.canShare?.({ files: [archivo] })) {
    try {
      await navigator.share({ files: [archivo], title: 'Planilla de la Tesorería' });
      return 'lista';
    } catch (err) {
      if (err?.name === 'AbortError') return 'cancelada';
    }
  }
  const url = URL.createObjectURL(archivo);
  const a = document.createElement('a');
  a.href = url;
  a.download = archivo.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  return 'lista';
}

function Planilla() {
  const db = useBase();
  const [armando, setArmando] = useState(false);
  const [aviso, mostrar] = useAviso();
  const bajar = async () => {
    setArmando(true);
    try {
      const r = await descargarPlanilla(db);
      if (r === 'lista') mostrar('Planilla lista.');
    } catch (err) {
      mostrar(`No se pudo armar la planilla: ${err.message}`);
    } finally { setArmando(false); }
  };
  return (
    <section className="bloque planilla">
      <h2>Planilla para rendir cuentas</h2>
      <p className="fila-sub">Un archivo .xlsx con el resumen, el estado de cuenta de cada hermano, la cobranza del año, los
        pagos, la cuenta con la Gran Tesorería, los gastos del taller y los valores de la cápita. Bajala una vez por mes:
        también te sirve de respaldo.</p>
      <button className="btn secundario" onClick={bajar} disabled={armando}>
        {armando ? 'Armando la planilla…' : 'Descargar planilla (.xlsx)'}
      </button>
      <Aviso texto={aviso} />
    </section>
  );
}

// Asientos del tesoro: depósito y débito de la Gran Tesorería, gasto del taller y otros ingresos (donativos…)
const TIPOS_ASIENTO = [['deposito', 'Depósito GT'], ['debito', 'Débito GT'], ['gasto', 'Gasto'], ['ingreso', 'Ingreso']];
const NOMBRE_ASIENTO = { deposito: 'Depósito a la GT', debito: 'Débito de la GT', gasto: 'Gasto del taller', ingreso: 'Otro ingreso' };
const AYUDA_ASIENTO = {
  deposito: 'Plata que pasás de tu poder a la Gran Tesorería.',
  debito: 'Lo que la Gran Tesorería descuenta de la cuenta de la logia (por ejemplo, la cuota de la Gran Logia).',
  gasto: 'Gasto del taller pagado con plata en tu poder. Guardá el comprobante.',
  ingreso: 'Plata que entra fuera de cápitas y derechos: un donativo, una colecta… Escribí en concepto de qué.',
};
const TABLA_ASIENTO = { deposito: 'movimientos_gt', debito: 'movimientos_gt', gasto: 'gastos', ingreso: 'ingresos' };

function CamposAsiento({ f, set, db, conTipo = true }) {
  const campo = (k) => (ev) => set({ ...f, [k]: ev.target.value });
  return (
    <>
      {conTipo && (
        <div className="segmento cuatro">
          {TIPOS_ASIENTO.filter(([k]) => k !== 'ingreso' || db.tieneIngresos).map(([k, et]) => (
            <label key={k} className={f.tipo === k ? 'activo' : ''}>
              <input type="radio" value={k} checked={f.tipo === k} onChange={() => set({ ...f, tipo: k })} />{et}
            </label>
          ))}
        </div>
      )}
      <p className="fila-sub">{AYUDA_ASIENTO[f.tipo]}</p>
      <input aria-label="Concepto" placeholder={f.tipo === 'deposito' ? 'Concepto (opcional)' : 'Concepto'} value={f.concepto}
        onChange={campo('concepto')} />
      {f.tipo === 'ingreso' && (
        <div className="en-linea">
          <input aria-label="De parte de" placeholder="De parte de (opcional)" value={f.deParte} onChange={campo('deParte')} />
          <select aria-label="Medio" value={f.medio} onChange={campo('medio')}>
            <option value="efectivo">Efectivo</option>
            <option value="transferencia">Transferencia</option>
            <option value="billetera">Billetera</option>
          </select>
        </div>
      )}
      <div className="en-linea">
        <div className="campo-pesos"><span aria-hidden="true">$</span>
          <input aria-label="Monto" inputMode="numeric" value={f.monto} onChange={campo('monto')} />
        </div>
        <input aria-label="Fecha" type="date" value={f.fecha} max={db.hoy} onChange={campo('fecha')} />
      </div>
    </>
  );
}

const validarAsiento = (f) => {
  const monto = aNumero(f.monto);
  if (!monto) return ['Indicá el monto.'];
  if (f.tipo !== 'deposito' && !f.concepto.trim()) return [f.tipo === 'ingreso' ? 'Escribí en concepto de qué.' : 'Escribí el concepto.'];
  return [null, monto];
};

export function Tesoro() {
  const db = useBase();
  const pos = posicion(db);
  const vacio = { tipo: 'deposito', concepto: '', monto: '', fecha: db.hoy, medio: 'efectivo', deParte: '' };
  const [form, setForm] = useState(vacio);
  const [corrigiendo, setCorrigiendo] = useState(null); // { id, tabla, motivo, ...campos }
  const [verTodos, setVerTodos] = useState(false);
  const [aviso, mostrar] = useAviso();
  const esTesorero = db.rol === 'tesorero';
  const asientos = [
    ...db.movimientos.map((m) => ({ ...m, tipoAsiento: m.tipo })),
    ...db.gastos.map((g) => ({ ...g, tipoAsiento: 'gasto' })),
    ...(db.ingresos || []).map((x) => ({ ...x, tipoAsiento: 'ingreso' })),
  ].sort((a, b) => b.fecha.localeCompare(a.fecha) || String(b.creado || '').localeCompare(String(a.creado || '')));
  const lista = verTodos ? asientos : asientos.slice(0, 10);

  const guardar = async (ev) => {
    ev.preventDefault();
    const [error, monto] = validarAsiento(form);
    if (error) return mostrar(error);
    try {
      if (form.tipo === 'gasto') await hacer('registrarGasto', { concepto: form.concepto.trim(), monto, fecha: form.fecha });
      else if (form.tipo === 'ingreso') await hacer('registrarIngreso', { concepto: form.concepto, monto, fecha: form.fecha, medio: form.medio, deParte: form.deParte });
      else await hacer('registrarMovimiento', { tipo: form.tipo, monto, fecha: form.fecha,
        concepto: form.concepto.trim() || (form.tipo === 'deposito' ? 'Depósito del tesorero' : 'Débito de la Gran Tesorería') });
      setForm({ ...vacio, tipo: form.tipo });
      mostrar({ gasto: 'Gasto registrado. Acordate de guardar el comprobante.', ingreso: 'Ingreso registrado.',
        deposito: 'Depósito registrado.', debito: 'Débito registrado.' }[form.tipo]);
    } catch (err) { mostrar(err.message); }
  };

  const abrirCorreccion = (a) => setCorrigiendo({ id: a.id, tabla: TABLA_ASIENTO[a.tipoAsiento], motivo: '', tipo: a.tipoAsiento,
    concepto: a.concepto === 'Depósito del tesorero' ? '' : a.concepto, monto: String(a.monto), fecha: a.fecha,
    medio: a.medio || 'efectivo', deParte: a.deParte || '' });
  const corregir = async (reemplazar) => {
    const c = corrigiendo;
    if (!c.motivo.trim()) return mostrar('Escribí el motivo de la corrección.');
    const [error, monto] = reemplazar ? validarAsiento(c) : [null, null];
    if (error) return mostrar(error);
    try {
      await hacer('corregirAsiento', { tabla: c.tabla, id: c.id, motivo: c.motivo.trim(),
        ...(reemplazar ? { destino: c.tipo, fecha: c.fecha, concepto: c.concepto.trim(), monto, medio: c.medio, deParte: c.deParte } : {}) });
      setCorrigiendo(null);
      mostrar(reemplazar ? 'Asiento corregido: el original quedó anulado con el motivo.' : 'Asiento anulado.');
    } catch (err) { mostrar(err.message); }
  };

  return (
    <>
      <h1>Tesoro</h1>
      <p className="sub">Cuánto tenés vos y cuánto hay en la Gran Tesorería</p>
      <section className="cuenta">
        <dl>
          <div><dt>{db.apertura.fecha > '2001' ? `Cobrado desde el ${fecha(db.apertura.fecha)}` : 'Cobrado'}</dt><dd>{pesos(pos.cobrado)}</dd></div>
          {pos.ingresos > 0 && <div><dt>Otros ingresos</dt><dd>+{pesos(pos.ingresos)}</dd></div>}
          <div><dt>Depositado en la Gran Tesorería</dt><dd>−{pesos(pos.depositado)}</dd></div>
          <div><dt>Gastos del taller</dt><dd>−{pesos(pos.gastos)}</dd></div>
          {pos.prestado > 0 && <div><dt>Préstamos y ayudas entregados</dt><dd>−{pesos(pos.prestado)}</dd></div>}
          {pos.devuelto > 0 && <div><dt>Devoluciones de préstamos</dt><dd>+{pesos(pos.devuelto)}</dd></div>}
          <div className="total"><dt>En tu poder</dt><dd>{pesos(pos.enPoder)}</dd></div>
        </dl>
        <p className="fila-sub">Saldo en la Gran Tesorería: <strong>{pesos(pos.saldoGT)}</strong>
          {pos.prestamosACobrar > 0 ? ` · Préstamos a cobrar: ${pesos(pos.prestamosACobrar)}` : ''}</p>
      </section>
      <Planilla />
      {esTesorero && (
        <form className="mini" onSubmit={guardar}>
          <h3>Registrar</h3>
          <CamposAsiento f={form} set={setForm} db={db} />
          <button className="btn" type="submit">Guardar</button>
        </form>
      )}
      <section className="bloque">
        <h2>Asientos</h2>
        {esTesorero && !db.tieneIngresos && (
          <p className="fila-sub marca">Para corregir asientos y cargar otros ingresos, falta correr el archivo 17 en Supabase.</p>
        )}
        <ul className="pagos-ficha asientos">
          {lista.map((a) => (
            <li key={a.id}>
              <div className="fila-plana">
                <div>
                  <p className="fila-titulo">{a.concepto}</p>
                  <p className="fila-sub">{NOMBRE_ASIENTO[a.tipoAsiento]} · {fecha(a.fecha)}{a.deParte ? ` · de parte de ${a.deParte}` : ''}</p>
                </div>
                <p className={`monto ${a.tipoAsiento === 'gasto' || a.tipoAsiento === 'debito' ? 'debe' : ''}`}>
                  {a.tipoAsiento === 'gasto' || a.tipoAsiento === 'debito' ? '−' : '+'}{pesos(a.monto)}</p>
              </div>
              {esTesorero && db.tieneIngresos && corrigiendo?.id !== a.id && (
                <button type="button" className="enlace anular-enlace" onClick={() => abrirCorreccion(a)}>Corregir</button>
              )}
              {corrigiendo?.id === a.id && (
                <div className="anular">
                  <p className="fila-sub">No se borra: el asiento queda anulado con el motivo y se carga el correcto.
                    Podés cambiar el tipo, el concepto, el monto o la fecha.</p>
                  <CamposAsiento f={corrigiendo} set={setCorrigiendo} db={db} />
                  <input aria-label="Motivo de la corrección" placeholder="Motivo (obligatorio): por ejemplo, era un gasto, no un depósito"
                    value={corrigiendo.motivo} onChange={(ev) => setCorrigiendo({ ...corrigiendo, motivo: ev.target.value })} />
                  <div className="acciones">
                    <button type="button" className="btn" onClick={() => corregir(true)}>Guardar corrección</button>
                    <button type="button" className="btn secundario" onClick={() => setCorrigiendo(null)}>Cancelar</button>
                  </div>
                  <button type="button" className="enlace anular-enlace" onClick={() => corregir(false)}>Anular sin reemplazo</button>
                </div>
              )}
            </li>
          ))}
        </ul>
        {asientos.length > 10 && !verTodos && (
          <button className="enlace" onClick={() => setVerTodos(true)}>Ver los {asientos.length} asientos</button>
        )}
      </section>
      {esTesorero && <ValorCapita />}
      {esTesorero && <DatosParaPagar />}
      <Aviso texto={aviso} />
    </>
  );
}
