
import axios from "axios";

const BASE = "http://127.0.0.1:5000/api/overlays";
const START_STREAM = "http://127.0.0.1:5000/api/start-stream";

export async function startStream(rtspUrl: string) {
  const res = await axios.post(START_STREAM, { rtsp_url: rtspUrl });
  return res.data;
}

export async function getOverlays() {
  const res = await axios.get(BASE);
  return res.data;
}

export async function createOverlay(overlay: any) {
  const res = await axios.post(BASE, overlay);
  return res.data;
}

export async function updateOverlay(id: string, data: any) {
  const res = await axios.put(`${BASE}/${id}`, data);
  return res.data;
}

export async function deleteOverlay(id: string) {
  const res = await axios.delete(`${BASE}/${id}`);
  return res.data;
}
