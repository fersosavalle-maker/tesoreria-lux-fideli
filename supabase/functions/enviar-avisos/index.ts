// Manda por mail los avisos pendientes desde la cuenta de Gmail de la tesorería.
// Secretos que carga el tesorero en Supabase (Edge Functions → Secrets): GMAIL_USER y GMAIL_APP_PASSWORD.
// La llama la base cuando se crean avisos y una tarea programada de respaldo; solo vacía la cola de avisos.
import { createClient } from 'npm:@supabase/supabase-js@2.49.4';
import nodemailer from 'npm:nodemailer@6.9.16';

const APP = 'https://tesoreria-lux-fideli.vercel.app';

function claveDeServicio(): string {
  try {
    const k = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}').default;
    if (k) return k;
  } catch { /* sigue con la clave clásica */ }
  return Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
}

const sb = createClient(Deno.env.get('SUPABASE_URL') ?? '', claveDeServicio(), { auth: { persistSession: false } });
const usuario = Deno.env.get('GMAIL_USER');
const clave = Deno.env.get('GMAIL_APP_PASSWORD');

const escapar = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

type Aviso = { r_id: string; r_email: string; r_nombres: string; r_titulo: string; r_texto: string };

Deno.serve(async () => {
  if (!usuario || !clave) {
    return Response.json({ error: 'Faltan los secretos GMAIL_USER y GMAIL_APP_PASSWORD' }, { status: 500 });
  }
  // Gmail por el puerto 465: las funciones de Supabase no pueden salir por el 25 ni el 587
  const transporte = nodemailer.createTransport({
    host: Deno.env.get('SMTP_HOST') ?? 'smtp.gmail.com', port: Number(Deno.env.get('SMTP_PORT') ?? 465),
    secure: true, auth: { user: usuario, pass: clave },
  });
  let enviados = 0;
  let errores = 0;
  for (let vuelta = 0; vuelta < 5; vuelta++) {
    const { data, error } = await sb.rpc('avisos_tomar_lote', { p_limite: 20 });
    if (error) return Response.json({ error: error.message, enviados, errores }, { status: 500 });
    const lote = (data ?? []) as Aviso[];
    if (lote.length === 0) break;
    const antes = errores;
    for (const a of lote) {
      try {
        await transporte.sendMail({
          from: `"Tesorería Lux Fideli 598" <${usuario}>`,
          to: a.r_email,
          subject: a.r_titulo,
          text: `Q:. H:. ${a.r_nombres}:\n\n${a.r_texto}\n\nEntrá a la app: ${APP}\n\nTesorería · R:. L:. Lux Fideli N.º 598`,
          html: `<p>Q:. H:. ${escapar(a.r_nombres)}:</p><p>${escapar(a.r_texto)}</p>`
            + `<p><a href="${APP}">Entrar a la app de la Tesorería</a></p>`
            + `<p style="color:#667085">Tesorería · R:. L:. Lux Fideli N.º 598</p>`,
        });
        await sb.rpc('avisos_marcar', { p_id: a.r_id, p_ok: true });
        enviados++;
      } catch (e) {
        await sb.rpc('avisos_marcar', { p_id: a.r_id, p_ok: false, p_error: String(e) });
        errores++;
      }
    }
    // Si algo falló, los reintentos quedan para la próxima llamada (no se insiste en seguida)
    if (errores > antes) break;
  }
  transporte.close();
  return Response.json({ enviados, errores });
});
