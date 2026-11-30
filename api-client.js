const LOCAL_API_URL = "http://127.0.0.1:3000";
const PRODUCTION_API_URL = "https://socialboostgh.onrender.com";

export const API_BASE_URL =
  window.location.hostname === "127.0.0.1" || window.location.hostname === "localhost"
    ? LOCAL_API_URL
    : PRODUCTION_API_URL;

export async function apiRequest(auth, path, body) {
  const user = auth.currentUser;
  if (!user) {
    throw new Error("Sign in with Google before continuing.");
  }

  const token = await user.getIdToken();
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify(body)
  });

  let result;
  try {
    result = await response.json();
  } catch {
    throw new Error("The payment server returned an invalid response.");
  }

  if (!response.ok) {
    const error = new Error(result.error || "The request could not be completed.");
    error.code = result.code;
    error.data = result;
    throw error;
  }

  return result;
}
