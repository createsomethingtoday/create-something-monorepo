// Where the eval scripts send a model request.
// The approved path is a Webflow key through OpenRouter: OPENROUTER_API_KEY, from Enterprise AI Ops.
// A direct OpenAI key continues to work, with a notice, so that an old setup does not stop.
// The request and the response have the same shape on the two routes (the Responses API).
import process from 'node:process';

export type ModelEndpoint = {
  route: 'openrouter' | 'openai-direct';
  url: string;
  key: string;
  model: string;
};

export const MODEL_KEY_HELP = 'Set OPENROUTER_API_KEY (a Webflow key through OpenRouter, from Enterprise AI Ops).';

let noticed = false;

export function modelEndpoint(model: string, env: NodeJS.ProcessEnv = process.env): ModelEndpoint | undefined {
  const openRouter = env.OPENROUTER_API_KEY?.trim();
  if (openRouter) {
    // OpenRouter names a model with its maker: openai/gpt-5.5.
    return { route: 'openrouter', url: 'https://openrouter.ai/api/v1/responses', key: openRouter, model: model.includes('/') ? model : `openai/${model}` };
  }
  const direct = env.OPENAI_API_KEY?.trim();
  if (!direct) return undefined;
  if (!noticed) {
    noticed = true;
    console.error(`Notice: this run sends its requests to OpenAI with OPENAI_API_KEY. ${MODEL_KEY_HELP}`);
  }
  return { route: 'openai-direct', url: 'https://api.openai.com/v1/responses', key: direct, model: model.replace(/^openai\//, '') };
}

export function requireModelEndpoint(model: string, env: NodeJS.ProcessEnv = process.env): ModelEndpoint {
  const endpoint = modelEndpoint(model, env);
  if (!endpoint) throw new Error(`No model key is set. ${MODEL_KEY_HELP}`);
  return endpoint;
}
