// Convierte las filas de Supabase al mismo formato que usa la demostración,
// así las pantallas y las cuentas son una sola.

const num = (v) => (v === null || v === undefined ? null : Number(v));

export function hoyArgentina() {
  return new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Argentina/Buenos_Aires' });
}

export function armarBase(f, userId, hoy = hoyArgentina()) {
  const recibos = new Map((f.recibos || []).map((r) => [r.pago_id, Number(r.numero)]));
  const rolesActivos = (f.roles || [])
    .filter((r) => r.user_id === userId && r.desde <= hoy && (!r.hasta || r.hasta >= hoy))
    .map((r) => r.rol);
  const yo = (f.personas || []).find((p) => p.user_id === userId);
  const apertura = (f.apertura || [])[0];
  const aj = (f.ajustes || [])[0] || {};
  return {
    hoy,
    yo: yo?.id || null,
    userId,
    esAdmin: rolesActivos.includes('admin'),
    roles: (f.roles || []).map((r) => ({ userId: r.user_id, rol: r.rol, desde: r.desde, hasta: r.hasta || null })),
    rol: rolesActivos.includes('tesorero') ? 'tesorero' : rolesActivos.includes('revisor') ? 'revisor' : 'hermano',
    valores: (f.valores || []).filter((v) => (v.categoria || 'normal') === 'normal')
      .map((v) => [v.vigente_desde.slice(0, 7), Number(v.monto)])
      .sort((a, b) => a[0].localeCompare(b[0])),
    valoresCategoria: (f.valores || []).filter((v) => v.categoria && v.categoria !== 'normal').reduce((m, v) => {
      m[v.categoria] = [...(m[v.categoria] || []), [v.vigente_desde.slice(0, 7), Number(v.monto)]]
        .sort((a, b) => a[0].localeCompare(b[0]));
      return m;
    }, {}),
    capitacionEspecial: (f.capitacion || []).filter((c) => !c.anulado).map((c) => ({
      id: c.id, personaId: c.persona_id, categoria: c.categoria, desde: c.desde.slice(0, 7),
      hasta: c.hasta ? c.hasta.slice(0, 7) : null, nota: c.nota || '',
    })),
    tieneCategorias: !!f.tieneCategorias,
    personas: (f.personas || []).map((p) => ({
      id: p.id, userId: p.user_id || null, legajo: p.legajo, apellido: p.apellido, nombres: p.nombres, grado: p.grado, email: p.email,
      estado: p.estado, condicion: p.condicion, nota: p.condicion === 'exenta' ? 'Exento' : '',
      motivoEstado: p.motivo_estado || '', estadoDesde: p.estado_desde || '',
    })),
    cargos: (f.cargos || []).map((c) => ({
      id: c.id, personaId: c.persona_id, periodo: c.periodo ? c.periodo.slice(0, 7) : null, concepto: c.concepto,
      capitas: Number(c.capitas), valorCongelado: num(c.valor_congelado), anulado: c.anulado, creado: c.creado_en,
      detalle: c.detalle || '',
    })),
    pagos: (f.pagos || []).map((p) => ({
      id: p.id, orden: p.creado_en, personaId: p.persona_id, fecha: p.fecha, monto: Number(p.monto), medio: p.medio,
      nroOperacion: p.nro_operacion || '', titular: p.titular_tercero || '', comprobante: p.comprobante_url || null,
      comprobanteRuta: p.comprobante || null, estado: p.estado, motivo: p.motivo || '', recibo: recibos.get(p.id) || null,
      cargoId: p.cargo_id || null,
    })),
    imputaciones: (f.imputaciones || []).map((i) => ({
      pagoId: i.pago_id, cargoId: i.cargo_id, monto: Number(i.monto), valor: Number(i.valor_capita), capitas: Number(i.capitas),
    })),
    movimientos: (f.movimientos || []).filter((m) => !m.anulado).map((m) => ({
      id: m.id, tipo: m.tipo, concepto: m.concepto, monto: Number(m.monto), fecha: m.fecha, creado: m.creado_en || '',
    })),
    gastos: (f.gastos || []).filter((g) => !g.anulado).map((g) => ({
      id: g.id, concepto: g.concepto, monto: Number(g.monto), fecha: g.fecha, creado: g.creado_en || '',
    })),
    ingresos: (f.ingresos || []).filter((x) => !x.anulado).map((x) => ({
      id: x.id, concepto: x.concepto, monto: Number(x.monto), fecha: x.fecha, medio: x.medio || 'efectivo',
      deParte: x.de_parte || '', creado: x.creado_en || '',
    })),
    tieneIngresos: !!f.tieneIngresos,
    prestamos: (f.prestamos || []).filter((x) => !x.anulado).map((x) => ({
      id: x.id, personaId: x.beneficiario_persona_id, texto: x.beneficiario_texto || '', tipo: x.tipo, monto: Number(x.monto),
      fecha: x.fecha, medio: x.medio || 'efectivo', cuotas: x.cuotas || null,
      primeraCuota: x.primera_cuota ? x.primera_cuota.slice(0, 7) : null, detalle: x.detalle || x.acta || '',
    })),
    devoluciones: (f.devoluciones || []).filter((d) => !d.anulado).map((d) => ({
      id: d.id, prestamoId: d.prestamo_id, monto: Number(d.monto), fecha: d.fecha, medio: d.medio || 'efectivo',
    })),
    tienePrestamos: !!f.tienePrestamos,
    ajustes: {
      diaDesde: aj.dia_desde ?? 1, diaHasta: aj.dia_hasta ?? 10, billetera: aj.billetera || '', titular: aj.titular || '',
      alias: aj.alias || '', cvu: aj.cvu || '', efectivo: aj.efectivo || '', nota: aj.nota || '',
      avisosMail: aj.avisos_mail || 'usuarios', tieneAvisos: 'avisos_mail' in aj,
      mailTesoreria: aj.mail_tesoreria || '', tieneSolicitudes: 'mail_tesoreria' in aj,
    },
    avisos: (f.avisos || []).map((a) => ({
      id: a.id, personaId: a.persona_id, tipo: a.tipo, titulo: a.titulo, texto: a.texto, creado: a.creado_en,
      mailEstado: a.mail_estado, mailError: a.mail_error || '',
    })),
    solicitudes: (f.solicitudes || []).map((s) => ({
      id: s.id, personaId: s.persona_id, nota: s.nota || '', creado: s.creado_en, estado: s.estado,
      atendida: s.atendida_en || null, mailEstado: s.mail_estado,
    })),
    // Catálogo de la Gran Logia: el último valor cargado de cada concepto
    aranceles: Object.values((f.aranceles || []).reduce((m, a) => {
      if (!m[a.concepto] || a.vigente_desde > m[a.concepto].vigenteDesde) {
        m[a.concepto] = { concepto: a.concepto, monto: Number(a.monto), vigenteDesde: a.vigente_desde, vigenteHasta: a.vigente_hasta || null };
      }
      return m;
    }, {})),
    tieneDerechos: !(f.pagos || []).length || 'cargo_id' in f.pagos[0],
    sinApertura: !apertura,
    apertura: apertura
      ? { fecha: apertura.fecha, enPoder: Number(apertura.en_poder_tesorero), saldoGT: Number(apertura.saldo_gt) }
      : { fecha: '2000-01-01', enPoder: 0, saldoGT: 0 },
  };
}
