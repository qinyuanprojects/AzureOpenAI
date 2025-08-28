// index.mjs
// ESM Azure Function (Node 20+). Exports the named entry 'httpTrigger' which matches function.json.

//import "openai/shims/node"; // recommended shim used in Azure quickstarts
import { AzureOpenAI } from "openai";
import { DefaultAzureCredential, getBearerTokenProvider } from "@azure/identity";

const endpoint = process.env.AZURE_OPENAI_ENDPOINT; // required
const deployment = process.env.AZURE_OPENAI_DEPLOYMENT; // required
const apiVersion = process.env.AZURE_OPENAI_API_VERSION || "2025-01-01-preview";

let clientSingleton = null;

/** lazy-initialize client (single instance reused across invocations) */
function getClient() {
  if (clientSingleton) return clientSingleton;
  if (!endpoint) throw new Error("AZURE_OPENAI_ENDPOINT is required.");

  // If an API key env var is present, use key auth (OK for dev / simple apps).
  if (process.env.AZURE_OPENAI_API_KEY) {
    clientSingleton = new AzureOpenAI({
      endpoint,
      apiKey: process.env.AZURE_OPENAI_API_KEY,
      apiVersion,
      deployment
    });
    return clientSingleton;
  }

  // Otherwise use Entra ID (DefaultAzureCredential -> managed identity / service principal)
  const credential = new DefaultAzureCredential();
  const scope = "https://cognitiveservices.azure.com/.default";
  const azureADTokenProvider = getBearerTokenProvider(credential, scope);

  clientSingleton = new AzureOpenAI({
    endpoint,
    azureADTokenProvider,
    apiVersion,
    deployment
  });

  return clientSingleton;
}

/** Exported Azure Function entrypoint (matches function.json entryPoint) */
export const httpTrigger = async function (context, req) {
  try {
    const bodyText = (req.body && req.body.text) || req.query?.text;
    if (!bodyText) {
      context.res = {
        status: 400,
        body: { error: "Please POST JSON { text: 'your document here' } or append ?text=..." }
      };
      return;
    }

    const client = getClient();

    // Build messages: system + user prompt (summarize)
    const messages = [
      { role: "system", content: "You are a concise summarization assistant." },
      { role: "user", content: `Summarize the following document in a short clear paragraph:\n\n${bodyText}` }
    ];

    // Call chat completions via the AzureOpenAI instance (deployment was set on client)
    const response = await client.chat.completions.create({
      messages,
      temperature: 0.2,
      max_tokens: 1500
    });

    // Response parsing: OpenAI->Azure shape
    const summary = response.choices?.[0]?.message?.content ?? response.choices?.[0]?.text ?? null;

    context.res = {
      status: 200,
      body: { summary }
    };
  } catch (err) {
    context.log.error("Summarization error:", err);
    context.res = {
      status: 500,
      body: { error: err?.message ?? String(err) }
    };
  }
};
