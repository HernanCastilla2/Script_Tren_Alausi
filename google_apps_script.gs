/**
 * Monitor automático del Tren Nariz del Diablo (Alausí - TicketÉxito)
 * Notificación por Gmail con fechas, horarios y cupos disponibles.
 * Ejecución: cada 5 minutos en Google Apps Script (100% gratis).
 *
 * Funciones disponibles:
 *  - instalarTriggerCada5Minutos(): Activa (o reinicia) el reloj automático cada 5 min.
 *  - monitorearTren(): Consulta TicketÉxito y envía correo si aparecen fechas nuevas.
 *  - probarCorreoConFechasActuales(): Envía un correo de prueba con las fechas y horas reales de hoy.
 *  - verHistorial(): Muestra el historial de aperturas guardadas y tu cuota disponible de Gmail.
 *  - desinstalarTrigger(): Detiene el monitoreo automático.
 */

const CONFIG = {
  EVENT_ID: "063823ac-91ad-439a-b352-53e48869dd0b",
  SUBEVENT_ID: "4b41d460-67f4-4408-9ecd-f0e752b61ba5",
  WEB_URL: "https://app.ticketexito.com/evento/trenalausi/actividad/tren-turistico",
  API_BASE: "https://api.ticketexito.com/web",
  TIMEZONE: "America/Guayaquil", // UTC-5 (Ecuador / Colombia)
  EMAIL_DESTINO: ""              // Déjalo vacío para usar automáticamente el Gmail de esta cuenta
};

// Fechas conocidas iniciales (se usa solo si el script aún no tiene memoria guardada).
const INITIAL_KNOWN_DATES = [
  "2026-10-08", "2026-10-09", "2026-10-10", "2026-10-11",
  "2026-10-15", "2026-10-16", "2026-10-17", "2026-10-18",
  "2026-10-22", "2026-10-23", "2026-10-24", "2026-10-25",
  "2026-10-29", "2026-10-30", "2026-10-31", "2026-11-01", "2026-11-02", "2026-11-03",
  "2026-11-06", "2026-11-07", "2026-11-08",
  "2026-11-12", "2026-11-13", "2026-11-14", "2026-11-15",
  "2026-11-19", "2026-11-20", "2026-11-21", "2026-11-22",
  "2026-11-26", "2026-11-27", "2026-11-28",
  "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06"
];

const DIAS_SEMANA = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];

/**
 * Configura el reloj automático cada 5 minutos y realiza una verificación inmediata.
 */
function instalarTriggerCada5Minutos() {
  desinstalarTrigger();

  ScriptApp.newTrigger("monitorearTren")
    .timeBased()
    .everyMinutes(5)
    .create();

  Logger.log("Trigger instalado: monitorearTren se ejecutará cada 5 minutos.");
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
 * Muestra en los logs las fechas conocidas, el historial de aperturas y la cuota restante de Gmail hoy.
 */
function verHistorial() {
  const props = PropertiesService.getScriptProperties();
  const historial = JSON.parse(props.getProperty("HISTORIAL") || "[]");
  const conocidas = JSON.parse(props.getProperty("KNOWN_DATES") || "[]");

  Logger.log("Cuota de correos Gmail restante hoy: " + MailApp.getRemainingDailyQuota() + " correos");
  Logger.log("=== FECHAS CONOCIDAS (" + conocidas.length + ") ===");
  Logger.log(conocidas.join(", "));
  Logger.log("=== HISTORIAL DE APERTURAS (" + historial.length + ") ===");
  historial.forEach(function (item) {
    Logger.log(item);
  });
}

/**
 * Envía un correo de prueba con las fechas y horarios REALES activos hoy en TicketÉxito
 * (no modifica tu historial ni las fechas guardadas).
 */
function probarCorreoConFechasActuales() {
  const props = PropertiesService.getScriptProperties();
  const res = obtenerFechasConApiKey(props);
  const fechas = res.fechas.sort();

  if (fechas.length === 0) {
    Logger.log("No hay fechas activas en el servidor en este momento.");
    return;
  }

  const detalles = fechas.map(function (fecha) {
    return obtenerHorariosDeFecha(fecha, res.apiKey);
  });

  const timestamp = formatearTimestamp(new Date());
  const enviado = enviarCorreoAlerta(fechas, detalles, timestamp, true);
  Logger.log("Correo de prueba enviado: " + enviado);
}

/**
 * Función principal ejecutada automáticamente cada 5 minutos.
 */
function monitorearTren() {
  try {
    const props = PropertiesService.getScriptProperties();
    let knownDates = JSON.parse(props.getProperty("KNOWN_DATES") || "null");
    if (!knownDates) {
      knownDates = INITIAL_KNOWN_DATES.slice();
      props.setProperty("KNOWN_DATES", JSON.stringify(knownDates));
    }

    const res = obtenerFechasConApiKey(props);
    const fechasServidor = res.fechas;
    Logger.log("Fechas activas en TicketÉxito: " + JSON.stringify(fechasServidor));

    const knownSet = new Set(knownDates);
    const nuevasFechas = fechasServidor
      .filter(function (f) { return !knownSet.has(f); })
      .sort();

    if (nuevasFechas.length === 0) {
      Logger.log("Sin fechas nuevas por ahora.");
      return;
    }

    // Consultamos los horarios y cupos disponibles únicamente para las fechas nuevas
    const detalles = nuevasFechas.map(function (fecha) {
      return obtenerHorariosDeFecha(fecha, res.apiKey);
    });

    const timestamp = formatearTimestamp(new Date());
    const correoOk = enviarCorreoAlerta(nuevasFechas, detalles, timestamp, false);

    if (correoOk) {
      const actualizadas = Array.from(new Set(knownDates.concat(nuevasFechas))).sort();
      props.setProperty("KNOWN_DATES", JSON.stringify(actualizadas));

      const resumenHorarios = detalles.map(function (d) {
        const horasTxt = d.horarios.length > 0
          ? d.horarios.map(function (h) { return h.hora + " (" + h.cupos + ")"; }).join(", ")
          : "sin detalle";
        return d.fecha + " [" + horasTxt + "]";
      }).join(" | ");

      const historial = JSON.parse(props.getProperty("HISTORIAL") || "[]");
      historial.push("[" + timestamp + "] Habilitadas: " + resumenHorarios);
      props.setProperty("HISTORIAL", JSON.stringify(historial));

      Logger.log("¡Alerta enviada a Gmail y estado guardado para: " + nuevasFechas.join(", ") + "!");
    } else {
      Logger.log("No se pudo enviar el correo; se reintentará en 5 minutos.");
    }
  } catch (err) {
    Logger.log("Error en monitorearTren: " + err.message);
  }
}

/**
 * Obtiene las fechas activas y retorna { fechas, apiKey }.
 * Reutiliza la API Key en caché y la renueva automáticamente si caduca (401/403).
 */
function obtenerFechasConApiKey(props) {
  let apiKey = props.getProperty("API_KEY");
  if (!apiKey) {
    apiKey = extraerApiKeyDesdeWeb();
    props.setProperty("API_KEY", apiKey);
  }

  const apiUrl = CONFIG.API_BASE + "/eventos/" + CONFIG.EVENT_ID + "/subeventos/" + CONFIG.SUBEVENT_ID + "/fechas";
  let resp = hacerGetApi(apiUrl, apiKey);

  if (resp.getResponseCode() === 401 || resp.getResponseCode() === 403) {
    Logger.log("API Key cambiada. Extrayendo nueva API Key...");
    apiKey = extraerApiKeyDesdeWeb();
    props.setProperty("API_KEY", apiKey);
    resp = hacerGetApi(apiUrl, apiKey);
  }

  if (resp.getResponseCode() !== 200) {
    throw new Error("Error consultando /fechas (" + resp.getResponseCode() + "): " + resp.getContentText());
  }

  const json = JSON.parse(resp.getContentText());
  const fechas = (json.data && json.data.fechas) ? json.data.fechas : [];
  return { fechas: fechas, apiKey: apiKey };
}

/**
 * Consulta los horarios, cupos totales y detalle por vagón (coche) para una fecha específica (YYYY-MM-DD).
 */
function obtenerHorariosDeFecha(fecha, apiKey) {
  const diaNombre = obtenerNombreDia(fecha);
  try {
    const url = CONFIG.API_BASE + "/eventos/" + CONFIG.EVENT_ID +
      "/subeventos/" + CONFIG.SUBEVENT_ID + "/fechas/" + fecha + "/tipotickets";
    const resp = hacerGetApi(url, apiKey);

    if (resp.getResponseCode() !== 200) {
      return { fecha: fecha, dia: diaNombre, horarios: [] };
    }

    const items = JSON.parse(resp.getContentText()).data || [];
    const porHora = {};

    items.forEach(function (item) {
      const fn = item.funcion || {};
      if (item.estado === "activo" && fn.web !== false && fn.hora) {
        const disp = (item.estado_counts && typeof item.estado_counts.disponible === "number")
          ? item.estado_counts.disponible
          : (item.aforo_disponible || 0);
        const total = (item.estado_counts && typeof item.estado_counts.total === "number")
          ? item.estado_counts.total
          : (item.aforo_maximo || disp);
        const nombreVagon = item.nombre_localidad || "Vagón";

        if (!porHora[fn.hora]) {
          porHora[fn.hora] = { cupos: 0, vagones: [] };
        }
        porHora[fn.hora].cupos += disp;
        porHora[fn.hora].vagones.push({ nombre: nombreVagon, disp: disp, total: total });
      }
    });

    const horarios = Object.keys(porHora).sort().map(function (hora) {
      const vagonesOrdenados = porHora[hora].vagones.sort(function (a, b) {
        return a.nombre.localeCompare(b.nombre, "es", { numeric: true });
      });
      return { hora: hora, cupos: porHora[hora].cupos, vagones: vagonesOrdenados };
    });

    return { fecha: fecha, dia: diaNombre, horarios: horarios };
  } catch (err) {
    Logger.log("No se pudieron consultar horarios de " + fecha + ": " + err.message);
    return { fecha: fecha, dia: diaNombre, horarios: [] };
  }
}

function hacerGetApi(url, apiKey) {
  return UrlFetchApp.fetch(url, {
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

function formatearTimestamp(dateObj) {
  const diaTexto = DIAS_SEMANA[Number(Utilities.formatDate(dateObj, CONFIG.TIMEZONE, "u")) % 7];
  return diaTexto + " " + Utilities.formatDate(dateObj, CONFIG.TIMEZONE, "yyyy-MM-dd HH:mm:ss") + " UTC-5";
}

function obtenerNombreDia(fechaISO) {
  const d = new Date(fechaISO + "T12:00:00-05:00");
  return DIAS_SEMANA[Number(Utilities.formatDate(d, CONFIG.TIMEZONE, "u")) % 7];
}

function enviarCorreoAlerta(fechas, detalles, timestamp, esPrueba) {
  try {
    const destino = CONFIG.EMAIL_DESTINO || Session.getEffectiveUser().getEmail();
    if (!destino) return false;

    const fechasStr = fechas.join(", ");
    const prefijoPrueba = esPrueba ? "[PRUEBA] " : "";

    // Cuerpo en texto plano (fechas, horarios y cupos por vagón)
    const lineasTexto = detalles.map(function (d) {
      if (d.horarios.length === 0) {
        return "• " + d.dia + " " + d.fecha + ": Ver horarios en la web";
      }
      const sublineas = d.horarios.map(function (h) {
        const vagonesStr = h.vagones.map(function (v) {
          return v.nombre + ": " + v.disp + "/" + v.total;
        }).join(", ");
        return "  - " + h.hora + " (" + h.cupos + " cupos): " + vagonesStr;
      }).join("\n");
      return "• " + d.dia + " " + d.fecha + ":\n" + sublineas;
    }).join("\n");

    const cuerpoTexto =
      "🚂 ¡Tiquetes del Tren de Alausí habilitados! Entra a comprar.\n\n" +
      "Fechas habilitadas: " + fechasStr + "\n" +
      "Detectado: " + timestamp + "\n\n" +
      "Horarios y cupos disponibles por vagón:\n" +
      lineasTexto + "\n\n" +
      "Entra a comprar aquí:\n" + CONFIG.WEB_URL;

    // Cuerpo HTML limpio con tabla de fechas, horarios, desglose por vagón y botón de compra
    const filasHtml = detalles.map(function (d) {
      const bloquesHora = d.horarios.length > 0
        ? d.horarios.map(function (h) {
            const vagonesHtml = h.vagones.map(function (v) {
              return "<span style='display:inline-block;background:#f5f5f5;border:1px solid #ddd;color:#333;padding:2px 6px;border-radius:4px;margin:2px 4px 2px 0;font-size:12px;'>" +
                v.nombre + ": <strong>" + v.disp + "/" + v.total + "</strong></span>";
            }).join(" ");
            return "<div style='margin-bottom:8px;'>" +
              "<div style='font-size:13px;color:#b71c1c;margin-bottom:3px;'>🕒 <strong>" + h.hora + "</strong> (" + h.cupos + " cupos totales)</div>" +
              "<div>" + vagonesHtml + "</div>" +
              "</div>";
          }).join("")
        : "<span style='color:#666;font-size:13px;'>Ver horarios en la web</span>";

      return "<tr>" +
        "<td style='padding:10px;border-bottom:1px solid #eee;font-weight:bold;vertical-align:top;white-space:nowrap;'>📅 " + d.dia + " " + d.fecha + "</td>" +
        "<td style='padding:10px;border-bottom:1px solid #eee;'>" + bloquesHora + "</td>" +
        "</tr>";
    }).join("");

    const htmlBody =
      "<div style='font-family:Arial,sans-serif;max-width:650px;padding:18px;border:2px solid #d32f2f;border-radius:10px;color:#222;'>" +
      "<h2 style='color:#d32f2f;margin-top:0;'>🚂 " + prefijoPrueba + "¡Tiquetes del Tren de Alausí habilitados!</h2>" +
      "<p style='font-size:14px;color:#555;margin-top:0;'><strong>Detectado:</strong> " + timestamp + "</p>" +
      "<table style='width:100%;border-collapse:collapse;margin:14px 0;'>" +
      "<thead><tr style='background:#fafafa;text-align:left;'>" +
      "<th style='padding:8px 10px;border-bottom:2px solid #ddd;'>Fecha</th>" +
      "<th style='padding:8px 10px;border-bottom:2px solid #ddd;'>Horarios y cupos por vagón</th>" +
      "</tr></thead>" +
      "<tbody>" + filasHtml + "</tbody>" +
      "</table>" +
      "<p style='margin:22px 0 6px;'>" +
      "<a href='" + CONFIG.WEB_URL + "' style='background:#d32f2f;color:#fff;padding:12px 22px;text-decoration:none;border-radius:6px;font-weight:bold;display:inline-block;'>🎟️ Entrar a comprar tiquetes</a>" +
      "</p>" +
      "</div>";

    MailApp.sendEmail({
      to: destino,
      subject: "🚂 " + prefijoPrueba + "Tren de Alausí: Tiquetes habilitados (" + fechasStr + ")",
      body: cuerpoTexto,
      htmlBody: htmlBody
    });

    Logger.log("Correo enviado correctamente a: " + destino);
    return true;
  } catch (err) {
    Logger.log("Error al enviar correo: " + err.message);
    return false;
  }
}
