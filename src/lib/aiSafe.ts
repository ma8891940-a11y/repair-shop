/**
 * WORKBOARD R2: رد المساعد الذكي ما يعرضش لصاحب المحل أو الموظف أي أوامر Terminal أو كود أو SQL أو خطوات مبرمجين.
 * الموديل متقاله ما يكتبش كده (تعليمات السيرفر)، وده فلتر أمان تاني في الواجهة لو كتب برضه:
 * - كتلة كود (```...```) بتتشال وبيتحط مكانها سطر واحد مؤدب (`notice`). ```json بس بيتساب محتواه (ردود منظمة البرنامج بيقراها).
 * - سطر شكله أمر (npx، git، $ ...) أو SQL أو بيقول "افتح Terminal" بيتشال بنفس الطريقة، والسطور ورا بعض = سطر واحد.
 * - `كود` جوه الكلام: لو أمر يتشال، وغير كده تفضل الكلمة من غير العلامات.
 */
const COMMAND = /^\s*(?:\$\s+[a-z]|#!|PS [A-Z]:\\)|^\s*(?:npx|npm|pnpm|yarn|deno|git|curl|wget|sudo|cd|supabase|vercel|adb|fastboot|pip|python3?|bash|sh|powershell|cmd|chmod)\s+\S/i;
const SQL = /^\s*(?:select\s+(?:\*|[a-z_][\w.]*(?:\s*,\s*[a-z_][\w.]*)*)\s+from\s+[a-z_][\w.]*|insert\s+into|update\s+\S+\s+set|delete\s+from|create\s+(?:or\s+replace\s+)?(?:table|policy|function|view|index)|alter\s+(?:table|policy)|drop\s+(?:table|policy|function|view)|grant\s+\S+\s+on|revoke\s+\S+\s+on|truncate\s+)/i;
const TERMINAL = /\b(?:open|launch|run|in|from|using)\s+(?:a\s+|the\s+|your\s+)?(?:terminal|command line|command prompt|powershell|cmd)\b|(?:\u0627\u0641\u062a\u062d|\u0634\u063a\u0651\u0644|\u0634\u063a\u0644|\u0627\u062f\u062e\u0644\s+\u0639\u0644\u0649|\u0645\u0646)\s+(?:\u0627\u0644)?(?:terminal|cmd|powershell|\u062a\u064a\u0631\u0645\u0646\u0627\u0644|\u062a\u0631\u0645\u0646\u0627\u0644|\u0633\u0637\u0631\s+\u0627\u0644\u0623\u0648\u0627\u0645\u0631|\u0645\u0648\u062c\u0647\s+\u0627\u0644\u0623\u0648\u0627\u0645\u0631)/i;

const isJsonLine = (line: string) => /^\s*["{}[\]]/.test(line);
const isTechLine = (line: string) => !isJsonLine(line) && (COMMAND.test(line) || SQL.test(line) || TERMINAL.test(line));

export function safeAnswer(text: string, notice: string): string {
  // 1) كتل الكود
  let s = text.replace(/(```|~~~)[ \t]*([\w-]*)[^\n]*\n?([\s\S]*?)\1/g, (_m, _f, lang: string, body: string) => (/^json/i.test(lang) || /^\s*[[{]/.test(body) ? body : `\n${notice}\n`));
  // 2) الكود جوه الكلام
  s = s.replace(/`([^`\n]+)`/g, (_m, code: string) => (isTechLine(code) ? notice : code));
  // 3) السطور اللي شكلها أوامر أو SQL أو Terminal، والمتكرر ورا بعض سطر واحد
  const out: string[] = [];
  for (const line of s.split('\n')) {
    const v = isTechLine(line) ? notice : line;
    if (v === notice && out.length && out[out.length - 1].trim() === notice) continue;
    out.push(v);
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
