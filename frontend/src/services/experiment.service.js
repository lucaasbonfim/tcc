import api from './api';
import {saveFile} from '../utils/download';

const file={headers:{'Content-Type':'application/octet-stream'}};

export const experiment = {
  async get(path, options) { return (await api.get(`/experiment${path}`,options)).data.data; },
  async post(path, data = {}) { return (await api.post(`/experiment${path}`,data)).data.data; },
  async put(path, data = {}) { return (await api.put(`/experiment${path}`,data)).data.data; },
  async upload(path, content) { return (await api.post(`/experiment${path}`,content,file)).data.data; },
  async download(path, filename) { saveFile((await api.get(`/experiment${path}`,{responseType:'blob'})).data,filename); },
  importSegments: async (projectId, documentId, content) =>
    (await api.post(`/experiment/projects/${projectId}/documents/${documentId}/segment-sets`,content,file)).data.data,
  importRules: async (projectId, setId, content) =>
    (await api.put(`/experiment/projects/${projectId}/segment-sets/${setId}/rules`,content,file)).data.data,
};
