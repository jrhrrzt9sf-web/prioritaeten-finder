type Task = {
  id: string;
  due: string | null;
  planned: string | null;
  reminder: string | null;
  title: string | null;
  updated: string;
  version: number;
};

const encoder = new TextEncoder();
const escapeText = (value: string) => value.replace(/\\/g, "\\\\")
  .replace(/\r\n|\r|\n/g, "\\n").replace(/[,;]/g, "\\$&");
function fold(line: string) {
  let total = 0;
  let result = "";
  for (const char of line) {
    const size = encoder.encode(char).length;
    if (total + size > 75) {
      result += "\r\n ";
      total = 1;
    }
    result += char;
    total += size;
  }
  return result;
}

function calendar(tasks: Task[]) {
  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Prioritaeten-Finder//Familienedition//DE",
    "CALSCALE:GREGORIAN", "X-WR-CALNAME:Prioritäten-Finder",
  ];
  for (const task of tasks) {
    const stamp = new Date(task.updated).toISOString().replace(/[-:]|\.\d{3}/g, "");
    const events = [
      { kind: "faellig", label: "Fällig", date: task.due, timed: false },
      { kind: "geplant", label: "Geplant", date: task.planned === task.due ? null : task.planned, timed: false },
      { kind: "erinnerung", label: "Erinnerung", date: task.reminder, timed: true },
    ];
    for (const {kind,label,date,timed} of events) {
      const pattern = timed ? /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/ : /^\d{4}-\d{2}-\d{2}$/;
      if (!date || !pattern.test(date)) continue;
      const start = date.replace(/[-:]/g, "") + (timed ? "00" : "");
      const title = escapeText(task.title || "Aufgabe");
      lines.push("BEGIN:VEVENT", "UID:" + task.id + "-" + kind + "@prioritaeten-finder",
        "DTSTAMP:" + stamp, "SEQUENCE:" + task.version,
        (timed ? "DTSTART:" : "DTSTART;VALUE=DATE:") + start, "SUMMARY:" + label + " · " + title);
      if (timed) lines.push("BEGIN:VALARM", "ACTION:DISPLAY", "TRIGGER:PT0S", "DESCRIPTION:" + title, "END:VALARM");
      lines.push("END:VEVENT");
    }
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}

Deno.serve(async (request) => {
  const headers = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow" };
  if (!["GET", "HEAD"].includes(request.method)) return new Response(null, {status:405,headers});
  const token = new URL(request.url).searchParams.get("key");
  if (!token || !/^[0-9a-f]{64}$/.test(token)) return new Response(null, {status:404,headers});
  const hash = await crypto.subtle.digest("SHA-256", encoder.encode(token));
  const linkHash = Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2,"0")).join("");
  const endpoint = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!endpoint || !serviceKey) return new Response(null, {status:503,headers});
  const result = await fetch(endpoint + "/rest/v1/rpc/calendar_events", {
    method:"POST",
    headers:{apikey:serviceKey,Authorization:"Bearer "+serviceKey,"Content-Type":"application/json"},
    body:JSON.stringify({link_hash:linkHash}),
  }).catch(() => null);
  if (!result?.ok) return new Response(null, {status:503,headers});
  const tasks: Task[] | null = await result.json();
  if (!tasks) return new Response(null, {status:404,headers});
  return new Response(request.method==="HEAD" ? null : calendar(tasks), {
    headers:{...headers,"Content-Type":"text/calendar; charset=utf-8"},
  });
});
