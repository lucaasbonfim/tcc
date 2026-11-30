import axios from "axios";

const REQUEST_TIMEOUT_MS = 120000;

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || 'http://localhost:3000/api',
  timeout: REQUEST_TIMEOUT_MS,
  withCredentials: true,
  headers: {
    "Content-Type": "application/json",
  },
});

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    // Um download recusado traz a mensagem dentro do arquivo.
    const body = error.response?.data instanceof Blob ? await error.response.data.text().then(JSON.parse).catch(() => null) : error.response?.data;
    const message =
      body?.error ||
      "Nao foi possivel concluir a requisicao. Tente novamente.";
    const normalizedError = new Error(message);

    normalizedError.status = error.response?.status;

    return Promise.reject(normalizedError);
  },
);

export default api;
