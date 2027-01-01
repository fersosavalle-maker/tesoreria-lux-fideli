import { useState } from 'react';
import { hacer, useBase } from './datos/almacen.js';
import { cargoVigente, categoriaDe, estadoCuenta, pendienteDeCargo, valorCapita } from './datos/demo.js';
import { CATEGORIAS, capitas, etiquetaCargo, fecha, pesos } from './datos/formato.js';
import { Aviso, Dialogo, GrillaAnio, GRADOS, MEDIOS, Recibo } from './Comunes.jsx';

const ir = (vista) => { location.hash = vista; };

function Copiable({ etiqueta, valor }) {
  const [ok, setOk] = useState(false);
  const copiar = async () => {
    try { await navigator.clipboard.writeText(valor); setOk(true); setTimeout(() => setOk(false), 2000); } catch { setOk(false); }
  };
  return (
    <div>
      <dt>{etiqueta}</dt>
      <dd><span className="copiable">{valor}</span>
        <button type="button" className="enlace" onClick={copiar}>{ok ? 'Copiado' : 'Copiar'}</button></dd>
    </div>
  );
}

export function ComoPagar({ db, compacto = false }) {
  const a = db.ajustes || {};
  const cat = categoriaDe(db, db.yo, db.hoy);
  const vc = valorCapita(db, db.hoy, cat);
  return (
    <section className="como-pagar">
      <h2>Cómo pagar</h2>
      {!compacto && <p>Las cápitas se pagan <strong>del {a.diaDesde} al {a.diaHasta} de cada mes</strong>.</p>}
      {a.alias || a.cvu ? (
        <dl className="datos-cuenta">
          {a.billetera && <div><dt>Cuenta</dt><dd>{a.billetera}</dd></div>}
          {a.titular && <div><dt>Titular</dt><dd>{a.titular}</dd></div>}
          {a.alias && <Copiable etiqueta="Alias" valor={a.alias} />}
          {a.cvu && <Copiable etiqueta="CVU / CBU" valor={a.cvu} />}
        </dl>
      ) : <p className="fila-sub">El tesorero todavía no cargó los datos para transferir.</p>}
      <p>Después de transferir, <strong>informá el pago acá con el comprobante</strong>: hasta que lo informes, el tesorero
        no sabe de quién es.</p>
      {a.efectivo && <p><strong>En efectivo:</strong> {a.efectivo}</p>}
      {!compacto && (
        <p>Tu deuda se cuenta en cápitas, no en pesos. Si te atrasás, cada cápita se paga al valor que tenga el día en que
          la pagues{vc ? ` (hoy, ${pesos(vc)}${cat !== 'normal' ? `, tu cápita de ${CATEGORIAS[cat].toLowerCase()}` : ''})` : ''}.</p>
      )}
      {a.nota && <p>{a.nota}</p>}
    </section>
  );
}

function Avisos({ db }) {
  // Se ven los avisos del mes en curso y los de los últimos 15 días (lo que sea más largo).
  const quince = new Date(Date.parse(`${db.hoy}T00:00:00Z`) - 15 * 864e5).toISOString();
  const mes = `${db.hoy.slice(0, 7)}-01T00:00:00.000Z`;
  const limite = mes < quince ? mes : quince;
  const mios = (db.avisos || []).filter((a) => a.personaId === db.yo && a.creado >= limite)
    .sort((a, b) => b.creado.localeCompare(a.creado)).slice(0, 3);
  if (!mios.length) return null;
  return (
    <section className="avisos" aria-label="Avisos">
      {mios.map((a) => (
        <article key={a.id} className={`aviso ${a.tipo}`}>
          <p className="aviso-titulo">{a.titulo} <span>{fecha(a.creado)}</span></p>
          <p>{a.texto}</p>
        </article>
      ))}
    </section>
  );
}

// Pedido de libre deuda: le llega por mail a la tesorería con el estado de la cuenta en ese momento
function LibreDeuda({ db, yo, e }) {
  const [abierto, setAbierto] = useState(false);
  const [nota, setNota] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  if (!db.ajustes?.tieneSolicitudes) return null;
  const mias = (db.solicitudes || []).filter((s) => s.personaId === yo.id).sort((a, b) => b.creado.localeCompare(a.creado));
  const pendiente = mias.find((s) => s.estado === 'pendiente');
  const ultima = mias[0];
  const debe = e.capitasAdeudadas > 0 || e.derechosPesos > 0;
  const cerrar = () => { setAbierto(false); setError(''); };
  const enviar = async () => {
    if (enviando) return;
    setEnviando(true);
    setError('');
    try {
      await hacer('solicitarLibreDeuda', { personaId: yo.id, nota });
      setAbierto(false);
      setNota('');
      setAviso('Listo: tu pedido de libre deuda le llegó a la tesorería.');
      setTimeout(() => setAviso(''), 4000);
    } catch (err) {
      setError(err.message);
    } finally {
      setEnviando(false);
    }
  };
  return (
    <section className="bloque libre-deuda">
      <h2>Libre deuda</h2>
      {pendiente ? (
        <p>Lo pediste el {fecha(pendiente.creado)}. La tesorería ya tiene tu pedido.</p>
      ) : (
        <>
          <p>Si necesitás el certificado de libre deuda, pedilo acá: le llega a la tesorería por mail.</p>
          {ultima?.estado === 'atendida' && ultima.atendida && (
            <p className="fila-sub">Tu último pedido se atendió el {fecha(ultima.atendida)}.</p>
          )}
          <button className="btn secundario" onClick={() => setAbierto(true)}>Solicitar libre deuda</button>
        </>
      )}
      {abierto && (
        <Dialogo titulo="Solicitar libre deuda" onCerrar={cerrar}>
          <div className="pedido">
            {debe ? (
              <p>Hoy figurás con una deuda de <strong>{pesos(e.deudaHoy)}</strong>
                {e.capitasAdeudadas > 0 ? ` (${capitas(e.capitasAdeudadas)})` : ''} al valor de hoy. El pedido le llega a la
                tesorería con ese estado; si ya pagaste, informá primero el pago.</p>
            ) : (
              <p>Estás al día. El pedido le llega a la tesorería por mail, junto con el estado de tu cuenta.</p>
            )}
            <label htmlFor="ld-nota">¿Para qué lo necesitás? <span className="opcional">(opcional)</span></label>
            <textarea id="ld-nota" rows="3" maxLength={300} value={nota} onChange={(ev) => setNota(ev.target.value)} />
            {error && <p className="error" role="alert">{error}</p>}
            <div className="acciones">
              <button className="btn" onClick={enviar} disabled={enviando}>{enviando ? 'Enviando…' : 'Enviar el pedido'}</button>
              <button className="btn secundario" onClick={cerrar}>Cancelar</button>
            </div>
          </div>
        </Dialogo>
      )}
      <Aviso texto={aviso} />
    </section>
  );
}

function DerechosPendientes({ db, yo }) {
  const vc = valorCapita(db) || 0;
  const lista = db.cargos.filter((c) => c.personaId === yo.id && !c.periodo && cargoVigente(db, c) && pendienteDeCargo(db, c) > 1e-6);
  if (!lista.length) return null;
  return (
    <section className="bloque">
      <h2>Derechos y aranceles pendientes</h2>
      <ul className="pendientes-ld">
        {lista.map((c) => (
          <li key={c.id}><span>{etiquetaCargo(c)}</span>
            <strong>{pesos(Math.round(pendienteDeCargo(db, c) * (c.valorCongelado || vc)))}</strong></li>
        ))}
      </ul>
    </section>
  );
}

export function Inicio() {
  const db = useBase();
  const yo = db.personas.find((p) => p.id === db.yo);
  const e = estadoCuenta(db, yo.id);
  const debe = e.capitasAdeudadas > 0 || e.derechosPesos > 0;
  const revision = e.enRevision.reduce((s, p) => s + p.monto, 0);
  return (
    <>
      <div className="saludo">
        <h1>Hola, {yo.nombres}</h1>
        <p className="sub">{GRADOS[yo.grado]} · R:. L:. Lux Fideli N.º 598</p>
      </div>
      <section className={`estado ${debe ? 'con-deuda' : 'al-dia'}`} aria-live="polite">
        {debe ? (
          <>
            <p className="estado-titulo">{e.capitasAdeudadas > 0 ? `Debés ${capitas(e.capitasAdeudadas)}` : 'Tenés derechos pendientes'}</p>
            <p className="estado-cifra">{pesos(e.deudaHoy)}</p>
            <p className="estado-nota">{e.capitasAdeudadas > 0 && e.derechosPesos > 0
              ? `al valor de hoy, con ${pesos(e.derechosPesos)} de derechos y aranceles` : 'al valor de hoy'}</p>
          </>
        ) : (
          <>
            <p className="estado-titulo">Estás al día</p>
            <p className="estado-cifra">{e.saldoAFavor > 0 ? `${pesos(e.saldoAFavor)} a favor` : 'Sin deuda'}</p>
            <p className="estado-nota">Gracias por tener tus cápitas al día</p>
          </>
        )}
        {revision > 0 && (
          <p className="estado-revision">
            Informaste {pesos(revision)}: el tesorero lo está revisando.
          </p>
        )}
        <button className="btn claro" onClick={() => ir('pagar')}>Informar un pago</button>
      </section>
      <Avisos db={db} />
      <DerechosPendientes db={db} yo={yo} />
      <section className="bloque">
        <h2>Tus cápitas de {db.hoy.slice(0, 4)}</h2>
        <GrillaAnio db={db} personaId={yo.id} />
      </section>
      <LibreDeuda db={db} yo={yo} e={e} />
      <ComoPagar db={db} />
    </>
  );
}

export function Pagar() {
  const db = useBase();
  const yo = db.personas.find((p) => p.id === db.yo);
  const e = estadoCuenta(db, yo.id);
  const [form, setForm] = useState({ monto: e.deudaHoy || valorCapita(db, db.hoy, categoriaDe(db, yo.id, db.hoy)) || '', fecha: db.hoy, medio: 'transferencia',
    nroOperacion: '', tercero: false, titular: '' });
  const [archivo, setArchivo] = useState(null);
  const [error, setError] = useState('');
  const [listo, setListo] = useState(null);
  const [enviando, setEnviando] = useState(false);
  const cambiar = (k) => (ev) => setForm({ ...form, [k]: ev.target.type === 'checkbox' ? ev.target.checked : ev.target.value });

  const elegirArchivo = (ev) => {
    const f = ev.target.files?.[0];
    if (!f) return;
    if (f.size > 8 * 1024 * 1024) { setError('El archivo pesa más de 8 MB. Probá con una captura de pantalla.'); return; }
    const lector = new FileReader();
    lector.onload = () => setArchivo({ nombre: f.name, url: lector.result, imagen: f.type.startsWith('image/'), file: f });
    lector.readAsDataURL(f);
    setError('');
  };

  const enviar = async (ev) => {
    ev.preventDefault();
    if (enviando) return;
    const monto = Math.round(Number(String(form.monto).replace(/\D/g, '')));
    if (!monto) return setError('Indicá el monto que pagaste.');
    if (!archivo) return setError('Adjuntá el comprobante: una captura o el PDF de la transferencia.');
    if (form.tercero && !form.titular.trim()) return setError('Indicá quién hizo el pago.');
    setEnviando(true);
    setError('');
    try {
      const pago = await hacer('informarPago', { personaId: yo.id, monto, fecha: form.fecha, medio: form.medio,
        nroOperacion: form.nroOperacion, titular: form.tercero ? form.titular : '', comprobante: archivo.url, archivo: archivo.file });
      setListo(pago);
    } catch (err) {
      setError(err.message);
    } finally {
      setEnviando(false);
    }
  };

  if (listo) {
    return (
      <section className="hecho">
        <h1>Pago informado</h1>
        <p>Informaste <strong>{pesos(listo.monto)}</strong> del {fecha(listo.fecha)}. Cuando el tesorero lo valide, el
          recibo aparece en «Mis pagos».</p>
        <p className="sub">Hasta entonces figura como “en revisión” y no cambia tu saldo.</p>
        <div className="acciones">
          <button className="btn" onClick={() => ir('inicio')}>Volver al inicio</button>
          <button className="btn secundario" onClick={() => ir('pagos')}>Ver mis pagos</button>
        </div>
      </section>
    );
  }

  return (
    <form className="formulario" onSubmit={enviar} noValidate>
      <h1>Informar un pago</h1>
      <p className="sub">{e.deudaHoy > 0 ? `Debés ${capitas(e.capitasAdeudadas)}: ${pesos(e.deudaHoy)}.` : 'Estás al día: lo que pagues queda a favor.'}</p>
      <ComoPagar db={db} compacto />

      <label htmlFor="monto">Monto pagado</label>
      <div className="campo-pesos">
        <span aria-hidden="true">$</span>
        <input id="monto" inputMode="numeric" value={form.monto} onChange={cambiar('monto')} autoComplete="off" />
      </div>

      <label htmlFor="fecha">Fecha del pago</label>
      <input id="fecha" type="date" value={form.fecha} max={db.hoy} onChange={cambiar('fecha')} />

      <fieldset>
        <legend>¿Cómo pagaste?</legend>
        <div className="segmento">
          {['transferencia', 'billetera'].map((m) => (
            <label key={m} className={form.medio === m ? 'activo' : ''}>
              <input type="radio" name="medio" value={m} checked={form.medio === m} onChange={cambiar('medio')} />
              {MEDIOS[m]}
            </label>
          ))}
        </div>
        <p className="ayuda">Si pagaste en efectivo, lo registra el tesorero en el momento.</p>
      </fieldset>

      <label htmlFor="op">Número de operación <span className="opcional">(si lo tenés)</span></label>
      <input id="op" inputMode="numeric" value={form.nroOperacion} onChange={cambiar('nroOperacion')} autoComplete="off" />

      <label htmlFor="comprobante">Comprobante</label>
      <label className={`adjuntar ${archivo ? 'con-archivo' : ''}`} htmlFor="comprobante">
        {archivo?.imagen ? <img src={archivo.url} alt="Vista previa del comprobante" /> : null}
        <span>{archivo ? archivo.nombre : 'Tocá para elegir una captura o un PDF'}</span>
      </label>
      <input id="comprobante" className="oculto" type="file" accept="image/*,application/pdf" onChange={elegirArchivo} />

      <label className="check" htmlFor="tercero">
        <input id="tercero" type="checkbox" checked={form.tercero} onChange={cambiar('tercero')} />
        Lo pagó otra persona desde su cuenta
      </label>
      {form.tercero && (
        <>
          <label htmlFor="titular">¿Quién?</label>
          <input id="titular" value={form.titular} onChange={cambiar('titular')} placeholder="Nombre del titular de la cuenta" />
        </>
      )}

      {error && <p className="error" role="alert">{error}</p>}
      <button className="btn ancho" type="submit" disabled={enviando}>{enviando ? 'Enviando…' : 'Enviar al tesorero'}</button>
    </form>
  );
}

const ESTADOS_PAGO = { aprobado: 'Aprobado', pendiente: 'En revisión', rechazado: 'Rechazado', anulado: 'Anulado' };

export function Pagos() {
  const db = useBase();
  const [abierto, setAbierto] = useState(null);
  const mios = db.pagos.filter((p) => p.personaId === db.yo)
    .sort((a, b) => b.fecha.localeCompare(a.fecha) || String(b.orden).localeCompare(String(a.orden), undefined, { numeric: true }));
  return (
    <>
      <h1>Mis pagos</h1>
      <p className="sub">{mios.length === 0 ? 'Todavía no hay pagos registrados.' : `${mios.length} ${mios.length === 1 ? 'pago registrado' : 'pagos registrados'}`}</p>
      <ul className="lista">
        {mios.map((p) => (
          <li key={p.id} className="fila">
            <div>
              <p className="fila-titulo">{fecha(p.fecha)} · {MEDIOS[p.medio]}</p>
              <p className="fila-sub">
                <span className={`chip ${p.estado}`}>{ESTADOS_PAGO[p.estado]}</span>
                {(p.estado === 'rechazado' || p.estado === 'anulado') && <span> {p.motivo}</span>}
              </p>
            </div>
            <div className="fila-der">
              <p className="monto">{pesos(p.monto)}</p>
              {p.recibo && <button className="enlace" onClick={() => setAbierto(p)}>Recibo</button>}
            </div>
          </li>
        ))}
      </ul>
      {abierto && (
        <Dialogo titulo="Recibo" onCerrar={() => setAbierto(null)}>
          <Recibo db={db} pago={abierto} />
        </Dialogo>
      )}
    </>
  );
}
