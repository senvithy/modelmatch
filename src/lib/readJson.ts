/**
 * Reads an API reply. If the server or host sent something that isn't JSON
 * (an error page, or nothing), say what happened instead of showing a
 * parser error.
 */
export async function readJson(res: Response) {
  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(
      res.status === 504 || res.status === 408
        ? "The test took too long and was stopped. Try again with fewer tasks."
        : `The server had a problem (error ${res.status}). Please try again in a minute.`,
    );
  }
  if (!res.ok) throw new Error(data?.error ?? "Something went wrong.");
  return data;
}
