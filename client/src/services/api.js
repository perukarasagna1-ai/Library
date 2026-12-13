import axios from 'axios';
import { dispatchFirebaseRequest } from './firebaseService';

const externalApiUrl = import.meta.env.VITE_API_URL;
const useExternalApi = typeof externalApiUrl === 'string' && /^https?:\/\//i.test(externalApiUrl);

const axiosInstance = axios.create({
  baseURL: externalApiUrl || '/api',
  headers: { 'Content-Type': 'application/json' },
});

axiosInstance.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('quizmaster-token');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

const api = {
  get: (url, config) =>
    useExternalApi ? axiosInstance.get(url, config) : dispatchFirebaseRequest('GET', url),
  post: (url, data, config) =>
    useExternalApi ? axiosInstance.post(url, data, config) : dispatchFirebaseRequest('POST', url, data),
  put: (url, data, config) =>
    useExternalApi ? axiosInstance.put(url, data, config) : dispatchFirebaseRequest('PUT', url, data),
  delete: (url, config) =>
    useExternalApi ? axiosInstance.delete(url, config) : dispatchFirebaseRequest('DELETE', url),
};

export default api;
