import { useEffect, useRef } from 'react';
import { mesesDelAnio, pendienteDeCargo } from './datos/demo.js';
import { MESES, MESES_CORTOS, enLetras, fecha, periodoLargo, pesos } from './datos/formato.js';

export const GRADOS = ['Candidato', 'Aprendiz', 'Compañero', 'Maestro'];
export const MEDIOS = { billetera: 'Billetera', transferencia: 'Transferencia', efectivo: 'Efectivo', traspaso: 'Tesorero anterior' };

const TRAZOS = {
  inicio: 'M3 10.5 12 3l9 7.5V21h-6v-6H9v6H3z',
  pagar: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 8v8M8 12h8',
  pagos: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6M9 16h3',
  panel: 'M4 20V11M10 20V5M16 20v-6M21 20H3',
  pendientes: 'M3 13l3-8h12l3 8v6H3zM3 13h5l1.5 2h5L16 13h5',
  hermanos: 'M9 11.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5M17 11a2.5 2.5 0 1 0 0-5M18 14.5c2 .4 3.3 2 3.8 4.5',
  tesoro: 'M3 9l9-5 9 5M5 9v9M10 9v9M14 9v9M19 9v9M3 20h18',
  cerrar: 'M6 6l12 12M18 6 6 18',
  check: 'M5 12.5l4.5 4.5L19 7',
  reloj: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2',
};

export function Icono({ nombre, size = 24 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={TRAZOS[nombre]} />
    </svg>
  );
}

const TEXTO_ESTADO = { pagada: 'paga', revision: 'en revisión', debe: 'debe', futura: '', nocorre: '' };

export function GrillaAnio({ db, personaId }) {
  const meses = mesesDelAnio(db, personaId);
  return (
    <>
      <ol className="anio" aria-label="Cápitas de 2026, mes por mes">
        {meses.map((m, i) => (
          <li key={m.periodo} className={`sello ${m.estado}`}
            title={`${MESES[i]}: ${TEXTO_ESTADO[m.estado] || 'sin cargo'}`}>
            <span className="mes">{MESES_CORTOS[i]}</span>
            {m.estado === 'pagada' && <Icono nombre="check" size={18} />}
            {m.estado === 'revision' && <Icono nombre="reloj" size={16} />}
            {m.estado === 'debe' && <span className="marca">debe</span>}
          </li>
        ))}
      </ol>
      <p className="leyenda">
        <span><i className="sello pagada" />Paga</span>
        <span><i className="sello revision" />En revisión</span>
        <span><i className="sello debe" />Debe</span>
        <span><i className="sello futura" />Por venir</span>
      </p>
    </>
  );
}

const unir = (xs) => (xs.length < 2 ? xs.join('') : xs.slice(0, -1).join(', ') + ' y ' + xs.at(-1));

export function conceptoDePago(db, pago) {
  const imps = db.imputaciones.filter((i) => i.pagoId === pago.id);
  const partes = [];
  const periodos = imps.map((i) => db.cargos.find((c) => c.id === i.cargoId)).filter((c) => c?.periodo);
  if (periodos.length) {
    const anios = [...new Set(periodos.map((c) => c.periodo.slice(0, 4)))];
    const nombres = periodos.map((c) => MESES[Number(c.periodo.slice(5)) - 1]);
    partes.push(`${periodos.length === 1 ? 'cápita' : 'cápitas'} de ${unir(nombres)} de ${anios.join(' y ')}`);
  }
  for (const i of imps) {
    const c = db.cargos.find((x) => x.id === i.cargoId);
    if (c && !c.periodo) {
      const etiqueta = { iniciacion: 'derecho de iniciación', aumento_salario: 'derecho de aumento de salario',
        exaltacion: 'derecho de exaltación' }[c.concepto] || 'derecho';
      partes.push(`${etiqueta} (${Math.round(i.capitas * 100) / 100} de ${c.capitas} cápitas a ${pesos(c.valorCongelado)})`);
    }
  }
  const aplicado = imps.reduce((s, i) => s + i.monto, 0);
  if (pago.monto - aplicado > 0) partes.push(`${pesos(pago.monto - aplicado)} a cuenta de cápitas futuras`);
  return unir(partes) || 'pago a cuenta';
}

export function Recibo({ db, pago }) {
  const persona = db.personas.find((p) => p.id === pago.personaId);
  const numero = `0001-${String(pago.recibo).padStart(8, '0')}`;
  const tratamiento = persona.grado === 0 ? 'Sr.' : 'Q:. H:.';
  return (
    <article className="recibo" aria-label={`Recibo ${numero}`}>
      <header>
        <div>
          <p className="recibo-logia">R:. L:. Lux Fideli N.º 598</p>
          <p className="recibo-sub">Tesorería</p>
        </div>
        <p className="recibo-num">Recibo N.º <strong>{numero}</strong></p>
      </header>
      <p className="recibo-texto">
        Recibí del {tratamiento} <strong>{persona.apellido}, {persona.nombres}</strong> la suma de pesos{' '}
        {enLetras(pago.monto)} (<strong className="cifra-num">{pesos(pago.monto)}</strong>) en concepto de{' '}
        {conceptoDePago(db, pago)}.
      </p>
      <dl className="recibo-datos">
        <div><dt>Fecha de pago</dt><dd>{fecha(pago.fecha)}</dd></div>
        <div><dt>Medio</dt><dd>{MEDIOS[pago.medio]}{pago.nroOperacion ? ` · Op. ${pago.nroOperacion}` : ''}</dd></div>
        {pago.titular && <div><dt>Pagó</dt><dd>{pago.titular}</dd></div>}
      </dl>
      <footer>
        <span className="firma">Tesorero</span>
      </footer>
    </article>
  );
}

export function Dialogo({ titulo, onCerrar, children }) {
  const ref = useRef(null);
  useEffect(() => {
    const tecla = (e) => e.key === 'Escape' && onCerrar();
    document.addEventListener('keydown', tecla);
    ref.current?.focus();
    return () => document.removeEventListener('keydown', tecla);
  }, [onCerrar]);
  return (
    <div className="velo" onClick={onCerrar}>
      <div className="hoja" role="dialog" aria-modal="true" aria-label={titulo} tabIndex={-1} ref={ref}
        onClick={(e) => e.stopPropagation()}>
        <div className="hoja-cab">
          <h2>{titulo}</h2>
          <button className="icono-btn" onClick={onCerrar} aria-label="Cerrar"><Icono nombre="cerrar" /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Aviso({ texto }) {
  if (!texto) return null;
  return <p className="toast" role="status">{texto}</p>;
}

const capital = (s) => s.toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());

export function apellido(p) {
  return capital(p.apellido);
}

export function nombreCorto(p) {
  return `${capital(p.apellido)}, ${p.nombres}`;
}

export { periodoLargo, pendienteDeCargo };
