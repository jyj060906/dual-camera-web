// 사진 점검 에이전트의 "작업 고르기" 단계. 점검 결과(숫자와 종류)만 받아 Claude에게 어떤 작업을 할지 묻는다.
// 사진은 받지 않는다. 위치(영역 번호)는 앱의 인식 도구가 준 것이라 AI는 작업과 이유만 고른다.
// ANTHROPIC_API_KEY는 Vercel 환경변수에만 둔다(앱 코드·깃허브에 넣지 않는다).
import { NextResponse } from "next/server";

const MODEL = "claude-haiku-5-5";
const ACTIONS = ["mosaic", "brighten", "lift_shadows", "match_color", "retake", "ask_user"] as const;

const SYSTEM = `너는 친구들과 사진을 주고받는 앱에서 사진을 올리기 전에 점검하는 에이전트다.
받은 점검 결과를 보고, 문제마다 어떤 작업을 할지 고른다. 사진 속 위치는 이미 인식 도구가 찾았으니 위치는 정하지 않는다.
작업 종류:
- mosaic: 개인정보일 가능성이 큰 영역(likely=true)을 가린다.
- ask_user: 개인정보인지 확실하지 않으면(likely=false) 가리지 말고 사용자에게 묻는다.
- brighten: 어두운 사진을 다른 사진의 평균 밝기에 맞춰 밝기 곡선(감마)으로 밝힌다. 먼저 쓴다.
- lift_shadows: 곡선이 한계에 닿아도 부족할 때 밝기 값을 더 올린다. 이전 시도에서 brighten을 썼다면 이것으로 바꿔 시도한다.
- match_color: 앞·뒤 사진의 밝기·색 온도(노란기 등) 차이가 클 때 한 사진을 다른 사진에 맞춘다.
- retake: 흔들린 사진은 고칠 수 없으니 다시 찍기를 권한다.
각 작업에는 한국어로 이유를 한 문장 쓴다(받은 숫자를 근거로 든다). 받은 문제에 없는 작업은 고르지 않는다.`;

type SupabaseUser = { id?: string };

// 로그인한 사용자만 쓸 수 있게 한다(키 사용량을 보호). 토큰은 Supabase에 물어 확인한다.
async function isSignedIn(token: string): Promise<boolean> {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!base || !anon) return false;
  const host = new URL(base).hostname;
  if (!host.endsWith(".supabase.co")) return false;
  const res = await fetch(`https://${host}/auth/v1/user`, { headers: { apikey: anon, authorization: `Bearer ${token}` } });
  if (!res.ok) return false;
  return Boolean(((await res.json()) as SupabaseUser).id);
}

export async function POST(req: Request) {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return NextResponse.json({ error: "no_key" }, { status: 503 });
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token || !(await isSignedIn(token).catch(() => false))) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  let body: { attempt?: unknown; issues?: unknown; history?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }
  const attempt = Number(body.attempt);
  if (!Number.isInteger(attempt) || attempt < 1 || attempt > 3 || !Array.isArray(body.issues) || body.issues.length > 40) {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }
  const input = JSON.stringify({ attempt, issues: body.issues, history: Array.isArray(body.history) ? body.history.slice(0, 3) : [] });
  if (input.length > 8000) return NextResponse.json({ error: "too_large" }, { status: 413 });

  // 키는 Anthropic 공식 주소(api.anthropic.com)로만 보낸다.
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({
      model: MODEL,
      max_tokens: 1024,
      system: SYSTEM,
      tools: [
        {
          name: "plan",
          description: "점검 결과에 대해 고른 작업 목록",
          input_schema: {
            type: "object",
            properties: {
              actions: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    type: { type: "string", enum: ACTIONS },
                    slot: { type: "string", enum: ["big", "small"] },
                    regionId: { type: "string" },
                    reason: { type: "string" },
                  },
                  required: ["type", "reason"],
                },
              },
            },
            required: ["actions"],
          },
        },
      ],
      tool_choice: { type: "tool", name: "plan" },
      messages: [{ role: "user", content: `점검 결과(JSON):\n${input}` }],
    }),
    signal: AbortSignal.timeout(15000),
  }).catch(() => null);
  if (!res || !res.ok) return NextResponse.json({ error: "upstream" }, { status: 502 });
  const data = (await res.json()) as { content?: { type: string; input?: { actions?: unknown } }[] };
  const tool = data.content?.find((c) => c.type === "tool_use");
  return NextResponse.json({ actions: tool?.input?.actions ?? [] });
}
