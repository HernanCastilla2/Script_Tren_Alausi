/**
 * Monitor automático del Tren Nariz del Diablo (Alausí - TicketÉxito)
 * Ejecución recomendada: cada 5 minutos en Google Apps Script.
 *
 * Funciones principales:
 *  - instalarTriggerCada5Minutos(): Configura el reloj automático cada 5 min y hace una primera prueba.
 *  - monitorearTren(): Consulta la API de TicketÉxito y notifica por ntfy + Gmail si hay fechas nuevas.
 *  - verHistorial(): Muestra en el registro todas las aperturas detectadas.
 *  - desinstalarTrigger(): Detiene el monitoreo automático.
 */

const CONFIG = {
  TOPIC: "tren_alausi_hernan_2026",
  NTFY_TOKEN: "PEGA_AQUI_TU_TOKEN", // Ej: "tk_xxxxxxxxxxxxxxxxxxxxxxxxx" (NUNCA lo subas a un repo público)
  EVENT_ID: "063823ac-91ad-439a-b352-53e48869dd0b",
  SUBEVENT_ID: "4b41d460-67f4-4408-9ecd-f0e752b61ba5",
  WEB_URL: "https://app.ticketexito.com/evento/trenalausi/actividad/tren-turistico",
  API_BASE: "https://api.ticketexito.com/web",
  TIMEZONE: "America/Guayaquil", // UTC-5 (Ecuador / Colombia)
  ENVIAR_CORREO_RESPALDO: true,
  EMAIL_DESTINO: ""              // Déjalo vacío para usar automáticamente el Gmail de esta cuenta
};

// Fechas conocidas previas a diciembre 2026.
// Al ejecutarlo por primera vez hoy, detectará de inmediato las fechas de diciembre como prueba real.
const INITIAL_KNOWN_DATES = [
  "2026-10-08", "2026-10-09", "2026-10-10", "2026-10-11",
  "2026-10-15", "2026-10-16", "2026-10-17", "2026-10-18",
  "2026-10-22", "2026-10-23", "2026-10-24", "2026-10-25",
  "2026-10-29", "2026-10-30", "2026-10-31", "2026-11-01", "2026-11-02", "2026-11-03",
  "2026-11-06", "2026-11-07", "2026-11-08",
  "2026-11-12", "2026-11-13", "2026-11-14", "2026-11-15",
  "2026-11-19", "2026-11-20", "2026-11-21", "2026-11-22",
  "2026-11-26", "2026-11-27", "2026-11-28"
];

/**
 * Ejecuta esta función UNA SOLA VEZ para activar el monitoreo cada 5 minutos
 * y hacer la primera verificación inmediata.
 */
function instalarTriggerCada5Minutos() {
  desinstalarTrigger();

  ScriptApp.newTrigger("monitorearTren")
    .timeBased()
    .everyMinutes(5)
    .create();

  Logger.log("Trigger instalado correctamente: monitorearTren se ejecutará cada 5 minutos.");
  monitorearTren();
}

/**
 * Detiene el monitoreo automático (útil cuando ya hayas comprado tus tiquetes).
 */
function desinstalarTrigger() {
  const triggers = ScriptApp.getProjectTriggers();
  let eliminados = 0;
  triggers.forEach(function (t) {
    if (t.getHandlerFunction() === "monitorearTren") {
      ScriptApp.deleteTrigger(t);
      eliminados++;
    }
  });
  Logger.log("Triggers eliminados: " + eliminados);
}

/**
 * Muestra en los logs el historial completo de aperturas detectadas.
 */
function verHistorial() {
  const props = PropertiesService.getScriptProperties();
  const historial = JSON.parse(props.getProperty("HISTORIAL") || "[]");
  const conocidas = JSON.parse(props.getProperty("KNOWN_DATES") || "[]");

  Logger.log("=== FECHAS CONOCIDAS (" + conocidas.length + ") ===");
  Logger.log(conocidas.join(", "));
  Logger.log("=== HISTORIAL DE APERTURAS (" + historial.length + ") ===");
  historial.forEach(function (item) {
    Logger.log(item);
  });
}

/**
 * Función principal ejecutada cada 5 minutos.
 */
function monitorearTren() {
  try {
    const props = PropertiesService.getScriptProperties();
    let knownDates = JSON.parse(props.getProperty("KNOWN_DATES") || "null");
    if (!knownDates) {
      knownDates = INITIAL_KNOWN_DATES.slice();
      props.setProperty("KNOWN_DATES", JSON.stringify(knownDates));
    }

    const fechasServidor = obtenerFechasDisponibles(props);
    Logger.log("Fechas activas en TicketÉxito: " + JSON.stringify(fechasServidor));

    const knownSet = new Set(knownDates);
    const nuevasFechas = fechasServidor
      .filter(function (f) { return !knownSet.has(f); })
      .sort();

    if (nuevasFechas.length === 0) {
      Logger.log("Sin fechas nuevas por ahora.");
      return;
    }

    const ahora = new Date();
    const diasSemana = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
    const diaTexto = diasSemana[Number(Utilities.formatDate(ahora, CONFIG.TIMEZONE, "u")) % 7];
    const timestamp = diaTexto + " " + Utilities.formatDate(ahora, CONFIG.TIMEZONE, "yyyy-MM-dd HH:mm:ss") + " UTC-5";
    const fechasStr = nuevasFechas.join(", ");

    const mensaje =
      "🚨 ¡Nuevas fechas habilitadas para el Tren de Alausí!\n\n" +
      "Nuevas fechas: " + fechasStr + "\n" +
      "Detectado: " + timestamp + "\n\n" +
      "¡Entra a comprar ahora!\n" + CONFIG.WEB_URL;

    // 1. Enviar notificación push urgente a ntfy.sh
    const ntfyOk = enviarNotificacionNtfy(mensaje);

    // 2. Enviar correo de respaldo a Gmail (opcional)
    let correoOk = false;
    if (CONFIG.ENVIAR_CORREO_RESPALDO) {
      correoOk = enviarCorreoRespaldo(fechasStr, timestamp, mensaje);
    }

    // Guardamos las fechas como conocidas si al menos un canal (ntfy o Gmail) notificó correctamente
    if (ntfyOk || correoOk) {
      const actualizadas = Array.from(new Set(knownDates.concat(nuevasFechas))).sort();
      props.setProperty("KNOWN_DATES", JSON.stringify(actualizadas));

      const historial = JSON.parse(props.getProperty("HISTORIAL") || "[]");
      historial.push("[" + timestamp + "] Habilitadas: " + fechasStr + " (ntfy=" + ntfyOk + ", gmail=" + correoOk + ")");
      props.setProperty("HISTORIAL", JSON.stringify(historial));

      Logger.log("¡Alerta enviada y estado guardado para: " + fechasStr + "! (ntfy=" + ntfyOk + ", gmail=" + correoOk + ")");
    } else {
      Logger.log("Ningún canal pudo notificar; se reintentará en 5 minutos.");
    }
  } catch (err) {
    Logger.log("Error en monitorearTren: " + err.message);
  }
}

/**
 * Obtiene las fechas usando la API Key en caché; si caduca (401/403), la extrae de nuevo automáticamente.
 */
function obtenerFechasDisponibles(props) {
  let apiKey = props.getProperty("API_KEY");
  if (!apiKey) {
    apiKey = extraerApiKeyDesdeWeb();
    props.setProperty("API_KEY", apiKey);
  }

  const apiUrl = CONFIG.API_BASE + "/eventos/" + CONFIG.EVENT_ID + "/subeventos/" + CONFIG.SUBEVENT_ID + "/fechas";
  let resp = consultarApiFechas(apiUrl, apiKey);

  // Si la API Key cambió por un nuevo despliegue de TicketÉxito, la renovamos al vuelo
  if (resp.getResponseCode() === 401 || resp.getResponseCode() === 403) {
    Logger.log("API Key vencida o cambiada. Extrayendo nueva API Key...");
    apiKey = extraerApiKeyDesdeWeb();
    props.setProperty("API_KEY", apiKey);
    resp = consultarApiFechas(apiUrl, apiKey);
  }

  if (resp.getResponseCode() !== 200) {
    throw new Error("Respuesta inesperada de la API (" + resp.getResponseCode() + "): " + resp.getContentText());
  }

  const json = JSON.parse(resp.getContentText());
  return (json.data && json.data.fechas) ? json.data.fechas : [];
}

function consultarApiFechas(apiUrl, apiKey) {
  return UrlFetchApp.fetch(apiUrl, {
    method: "get",
    muteHttpExceptions: true,
    headers: {
      "x-api-key": apiKey,
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"
    }
  });
}

function extraerApiKeyDesdeWeb() {
  const htmlResp = UrlFetchApp.fetch(CONFIG.WEB_URL, {
    method: "get",
    headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36" }
  });
  const html = htmlResp.getContentText();

  const matchJs = html.match(/src="(main-.*?\.js)"/);
  if (!matchJs) {
    throw new Error("No se encontró el archivo JS principal en el HTML.");
  }

  const jsUrl = "https://app.ticketexito.com/" + matchJs[1];
  const jsResp = UrlFetchApp.fetch(jsUrl, {
    method: "get",
    headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36" }
  });
  const jsText = jsResp.getContentText();

  const matchKey = jsText.match(/api_key:"(.*?)"/);
  if (!matchKey) {
    throw new Error("No se encontró api_key en el bundle JS.");
  }

  return matchKey[1];
}

/**
 * Función rápida para probar únicamente el envío a ntfy con tu token y ver su respuesta en los logs.
 */
function probarNtfy() {
  const ok = enviarNotificacionNtfy("🔔 Prueba de alerta urgente en ntfy con token personal desde Google Apps Script.");
  Logger.log("Resultado probarNtfy: " + ok);
}

/**
 * Función rápida para probar ambos canales (ntfy + Gmail) al mismo tiempo.
 */
function probarAmbosCanales() {
  const ahora = new Date();
  const timestamp = Utilities.formatDate(ahora, CONFIG.TIMEZONE, "yyyy-MM-dd HH:mm:ss") + " UTC-5";
  const mensaje = "🔔 Prueba de doble notificación (ntfy + Gmail).\nHora: " + timestamp + "\n" + CONFIG.WEB_URL;
  const ntfyOk = enviarNotificacionNtfy(mensaje);
  const gmailOk = enviarCorreoRespaldo("PRUEBA", timestamp, mensaje);
  Logger.log("Resultado prueba -> ntfy=" + ntfyOk + ", gmail=" + gmailOk);
}

function enviarNotificacionNtfy(mensaje) {
  const payload = JSON.stringify({
    topic: CONFIG.TOPIC,
    title: "Tren Nariz del Diablo: Nuevas Fechas",
    message: mensaje,
    priority: 5,
    tags: ["rotating_light", "train"],
    click: CONFIG.WEB_URL
  });

  const headers = {};
  if (CONFIG.NTFY_TOKEN && CONFIG.NTFY_TOKEN !== "PEGA_AQUI_TU_TOKEN") {
    headers["Authorization"] = "Bearer " + CONFIG.NTFY_TOKEN.trim();
  }

  for (let intento = 1; intento <= 2; intento++) {
    const resp = UrlFetchApp.fetch("https://ntfy.sh", {
      method: "post",
      contentType: "application/json; charset=utf-8",
      headers: headers,
      payload: payload,
      muteHttpExceptions: true
    });

    const code = resp.getResponseCode();
    const body = resp.getContentText();
    Logger.log("ntfy intento " + intento + " -> HTTP " + code + " | " + body);

    if (code >= 200 && code < 300) {
      return true;
    }
    if (code === 429 && intento === 1) {
      Utilities.sleep(2500);
    } else {
      break;
    }
  }
  return false;
}

function enviarCorreoRespaldo(fechasStr, timestamp, mensaje) {
  try {
    const destino = CONFIG.EMAIL_DESTINO || Session.getEffectiveUser().getEmail();
    if (!destino) return false;

    const htmlBody =
      "<div style='font-family:Arial,sans-serif;max-width:560px;padding:16px;border:2px solid #d32f2f;border-radius:10px;'>" +
      "<h2 style='color:#d32f2f;margin-top:0;'>🚨 ¡Nuevas fechas habilitadas — Tren de Alausí!</h2>" +
      "<p style='font-size:16px;'><strong>Nuevas fechas:</strong> " + fechasStr + "</p>" +
      "<p style='font-size:14px;color:#444;'><strong>Detectado:</strong> " + timestamp + "</p>" +
      "<p style='margin:22px 0;'>" +
      "<a href='" + CONFIG.WEB_URL + "' style='background:#d32f2f;color:#fff;padding:12px 20px;text-decoration:none;border-radius:6px;font-weight:bold;display:inline-block;'>🎟️ Entrar a comprar tiquetes</a>" +
      "</p>" +
      "</div>";

    MailApp.sendEmail({
      to: destino,
      subject: "🚨 [URGENTE] Tren de Alausí: Nuevas fechas habilitadas (" + fechasStr + ")",
      body: mensaje,
      htmlBody: htmlBody
    });
    Logger.log("Correo de respaldo enviado a: " + destino);
    return true;
  } catch (err) {
    Logger.log("No se pudo enviar correo de respaldo: " + err.message);
    return false;
  }
}
