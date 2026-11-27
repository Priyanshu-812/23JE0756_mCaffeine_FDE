export async function callProcessor(path, body, headers = {}) {
  const { PROCESSOR_URL, PROCESSOR_TOKEN } = process.env;
  if (!PROCESSOR_URL || !PROCESSOR_TOKEN) throw new Error('Processor configuration missing');
  const response = await fetch(new URL(path, PROCESSOR_URL), {
    method: 'POST',
    headers: { ...headers, Authorization: `Bearer ${PROCESSOR_TOKEN}` },
    body,
    signal: AbortSignal.timeout(45000),
  });
  if (![200, 400, 413, 422].includes(response.status)) {
    throw new Error('Processor unavailable');
  }
  return { status: response.status, data: await response.json() };
}

export function pdfForm(bytes, useGemini = false) {
  const data = new FormData();
  data.append('pdf', new Blob([bytes], { type: 'application/pdf' }), 'po.pdf');
  if (useGemini && process.env.ALLOW_GEMINI === '1') data.append('use_gemini', 'true');
  return data;
}
