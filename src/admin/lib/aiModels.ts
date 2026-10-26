import type { AiModelOption, AiModelsData, AiPurpose } from "../api";

export const PROVIDER_NAME: Record<string, string> = {
  openai: "OpenAI",
  anthropic: "Anthropic",
  google: "Google Gemini",
};

/** Which provider a model *name* looks like (mirrors guess_provider in router.py). Hint only. */
export function guessProvider(model: string): "anthropic" | "google" | "openai" | null {
  const m = model.trim().toLowerCase().replace(/^ft:/, "");
  if (m.startsWith("claude")) return "anthropic";
  if (/^(gemini|gemma|learnlm)/.test(m)) return "google";
  if (/^(gpt|chatgpt|chat-latest|codex)/.test(m) || /^o\d/.test(m)) return "openai";
  return null;
}

type ModelWarning = { tone: "danger" | "warning"; text: string };

/** What an admin should know about a model for a provider before saving it. */
export function modelWarnings(
  model: string,
  provider: string,
  data: AiModelsData | undefined,
  changed = true,
): ModelWarning[] {
  const id = model.trim();
  if (!id) return [{ tone: "danger", text: "모델 이름을 입력하세요." }];
  const name = PROVIDER_NAME[provider] ?? provider;
  const guessed = guessProvider(id);
  if (guessed && guessed !== provider) {
    return [
      {
        tone: "danger",
        text: `'${id}'은(는) ${PROVIDER_NAME[guessed]} 모델 이름으로 보입니다. 제공사를 ${PROVIDER_NAME[guessed]}(으)로 바꾸거나 ${name} 모델을 고르세요.`,
      },
    ];
  }
  if (!data) return [];
  const option = data.models.find((m) => m.id === id && m.provider === provider);
  if (option && !option.compatible) {
    return [
      {
        tone: "danger",
        text: `${option.incompatible_reason ?? "텍스트 생성을 지원하지 않는 모델"}이라 쓸 수 없습니다.`,
      },
    ];
  }
  const out: ModelWarning[] = [];
  const listing = data.providers.find((p) => p.id === provider);
  if (listing && !listing.enabled) {
    out.push({
      tone: "warning",
      text: `${name} 연동이 꺼져 있어 이 용도는 호출되지 않고 오류로 멈춥니다. ${name} 항목에서 켜세요.`,
    });
  } else if (listing && !listing.key_configured) {
    out.push({
      tone: "warning",
      text: `${name} API 키가 없어 이 용도는 호출되지 않고 오류로 멈춥니다. ${name} 항목에서 키를 입력하세요.`,
    });
  }
  const providerModels = data.models.filter((m) => m.provider === provider);
  if (listing?.listing === "live" && !isListed(id, providerModels)) {
    out.push({
      tone: "warning",
      text: `이 계정의 ${name} 모델 목록에 없는 이름입니다. 오타가 없는지 확인하세요. 목록에 아직 없는 새 모델이라면 그대로 저장해도 됩니다.`,
    });
  } else if (changed && !option && listing && listing.listing !== "live") {
    out.push({
      tone: "warning",
      text: `${name} 모델 목록을 불러올 수 없어 이 이름이 맞는지 확인하지 못했습니다. 저장한 뒤 '연결 테스트'로 확인하세요.`,
    });
  }
  if (option && !option.priced) {
    out.push({
      tone: "warning",
      text: "가격표에 없는 모델이라 높게 잡은 대체 요율로 비용을 계산해 예산에 반영합니다.",
    });
  }
  return out;
}

function isListed(id: string, models: AiModelOption[]): boolean {
  return models.some((m) => m.id === id || m.id.startsWith(`${id}-`) || id.startsWith(`${m.id}-`));
}

/** The model to switch to when the provider changes: the provider's best fit for the purpose. */
export function suggestedModel(provider: string, purpose: AiPurpose, data: AiModelsData | undefined): string | null {
  const options = (data?.models ?? []).filter((m) => m.provider === provider && m.compatible);
  return (options.find((m) => m.recommended_for.includes(purpose)) ?? options[0])?.id ?? null;
}
