
import  { useEffect, useRef, useState } from "react";
import ReactHlsPlayer from "react-hls-player";
import { Rnd } from "react-rnd";
import {
  startStream,
  getOverlays,
  createOverlay,
  updateOverlay,
  deleteOverlay,
} from "../api/overlayApi";
import axios from "axios";

interface RawOverlay { 
  _id?: string;
  type?: string;
  content?: string;
  text?: string;
  imageUrl?: string;
  image_url?: string;
  position?: { x: number; y: number };
  size?: { width: number; height: number };
}

interface Overlay {
  _id?: string;
  type: "text" | "image";
  content?: string;        
  imageUrl?: string | null; 
  position: { x: number; y: number };
  size: { width: number; height: number };
}

const DEFAULT_SIZE = { width: 150, height: 50 };
const DEFAULT_POSITION = { x: 50, y: 50 };

export default function VideoPlayer(): JSX.Element {
  const [rtspUrl, setRtspUrl] = useState("");
  const [streamUrl, setStreamUrl] = useState("");
  const [overlays, setOverlays] = useState<Overlay[]>([]);
  const [newText, setNewText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const contentDebounceRef = useRef<Record<string, number | NodeJS.Timeout>>({});

  const normalize = (r: RawOverlay): Overlay => {
    const imageUrl = r.imageUrl ?? r.image_url ?? null;
    const isImage = (r.type === "image") || Boolean(imageUrl);
    return {
      _id: r._id,
      type: isImage ? "image" : "text",
      content: r.content ?? r.text ?? "",
      imageUrl: imageUrl ?? null,
      position: r.position ?? { ...DEFAULT_POSITION },
      size: r.size ?? { ...DEFAULT_SIZE },
    };
  };

  const fetchOverlays = async () => {
    try {
      const raw = await getOverlays();
      const normalized: Overlay[] = (raw || []).map((r: RawOverlay) => normalize(r));
      setOverlays(normalized);
    } catch (err) {
      console.error("fetchOverlays failed", err);
    }
  };

  useEffect(() => {
    fetchOverlays();
  }, []);

  const handleStartStream = async () => {
    if (!rtspUrl.trim()) return alert("Please provide an RTSP URL");
    try {
      const res = await startStream(rtspUrl.trim());
      if (res?.stream_url) setStreamUrl(res.stream_url);
      else alert("Server did not return stream_url");
    } catch (err) {
      console.error("startStream", err);
      alert("Failed to start stream");
    }
  };

  // Add text overlay (sends x,y,width,height)
  const handleAddText = async () => {
    if (!newText.trim()) return alert("Enter overlay text");
    const payload = {
      type: "text",
      content: newText.trim(),
      position: { ...DEFAULT_POSITION },
      size: { ...DEFAULT_SIZE },
    };
    try {
      const saved: RawOverlay = await createOverlay(payload);
      setOverlays((prev) => [...prev, normalize(saved)]);
      setNewText("");
    } catch (err) {
      console.error("createOverlay (text) failed", err);
      alert("Failed to create overlay");
    }
  };

  const handleUploadImage = async () => {
    if (!file) return alert("Choose an image first");
    console.log("file", file);
    const fd = new FormData();
    fd.append("file", file);
    console.log("uploading", fd);
    try {
      const upRes = await axios.post("http://127.0.0.1:5000/api/upload-logo", fd, {
        headers: { "Content-Type": "multipart/form-data" },
      });

      console.log("upload response", upRes);
      const imageUrl = upRes.data?.imageUrl ?? upRes.data?.image_url;
      if (!imageUrl) throw new Error("upload did not return imageUrl");

      const payload = {
        type: "image",
        imageUrl,
        position: { ...DEFAULT_POSITION },
        size: { ...DEFAULT_SIZE },
      };
      const saved: RawOverlay = await createOverlay(payload);
      setOverlays((prev) => [...prev, normalize(saved)]);
      setFile(null);
    } catch (err) {
      console.error("upload/create image overlay failed", err);
      alert("Image upload or overlay creation failed");
    }
  };

  // Drag stop -> update position
  const handleDragStop = async (id: string | undefined, x: number, y: number) => {
    if (!id) return;
  
    setOverlays((prev) => prev.map((o) => (o._id === id ? { ...o, position: { x, y } } : o)));
    try {
      await updateOverlay(id, { position: { x, y } });
    } catch (err) {
      console.error("update position failed", err);
      fetchOverlays();
    }
  };

  // Resize stop -> update size & position
  const handleResizeStop = async (
    id: string | undefined,
    width: number,
    height: number,
    position: { x: number; y: number }
  ) => {
    if (!id) return;
    setOverlays((prev) => prev.map((o) => (o._id === id ? { ...o, size: { width, height }, position } : o)));
    try {
      await updateOverlay(id, { size: { width, height }, position });
    } catch (err) {
      console.error("update size failed", err);
      fetchOverlays();
    }
  };

  const handleContentChange = (id: string | undefined, value: string) => {
    if (!id) return;
    setOverlays((prev) => prev.map((o) => (o._id === id ? { ...o, content: value } : o)));
    const existing = contentDebounceRef.current[id];
    if (existing) clearTimeout(existing as number);
    contentDebounceRef.current[id] = setTimeout(async () => {
      try {
        await updateOverlay(id, { content: value });
      } catch (err) {
        console.error("update content failed", err);
      } finally {
        delete contentDebounceRef.current[id];
      }
    }, 500);
  };

  // Delete overlay
  const handleDelete = async (id: string | undefined) => {
    if (!id) return;
    try {
      await deleteOverlay(id);
      setOverlays((prev) => prev.filter((o) => o._id !== id));
    } catch (err) {
      console.error("delete failed", err);
      fetchOverlays();
    }
  };

  return (
    <div className="p-6">
      <h2 className="text-2xl font-bold mb-4">🎥 Live Stream Viewer</h2>

      <div className="flex gap-2 mb-4">
        <input
          type="text"
          placeholder="rtsp://..."
          value={rtspUrl}
          onChange={(e) => setRtspUrl(e.target.value)}
          className="border p-2 rounded flex-grow"
        />
        <button onClick={handleStartStream} className="bg-blue-600 text-white px-4 py-2 rounded">
          Start Stream
        </button>
      </div>

      <div className="flex gap-4 mb-4 items-center">
        <div>
          <input
            type="text"
            placeholder="Text overlay"
            value={newText}
            onChange={(e) => setNewText(e.target.value)}
            className="border p-2 rounded"
          />
          <button onClick={handleAddText} className="ml-2 bg-green-600 text-white px-3 py-2 rounded">
            Add Text
          </button>
        </div>

        <div>
          <input type="file" accept="image/*" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          <button onClick={handleUploadImage} className="ml-2 bg-purple-600 text-white px-3 py-2 rounded">
            Upload Logo
          </button>
        </div>

        <div>
          <button onClick={fetchOverlays} className="bg-gray-700 text-white px-3 py-2 rounded">
            Refresh
          </button>
        </div>
      </div>

      {streamUrl ? (
        <div className="relative border rounded overflow-hidden" style={{ minHeight: 360 }}>
          <ReactHlsPlayer src={streamUrl} autoPlay controls width="100%" height="auto" />

     
          <div className="absolute inset-0" style={{ pointerEvents: "none" }}>
            {overlays.map((o) => {
              const id = o._id!;
              const pos = o.position ?? DEFAULT_POSITION;
              const size = o.size ?? DEFAULT_SIZE;

              return (
                <Rnd
                  key={id}
                  bounds="parent"
                  size={{ width: size.width, height: size.height }}
                  position={{ x: pos.x, y: pos.y }}
                  onDragStop={(e, d) =>{ handleDragStop(id, d.x, d.y)}}
                  onResizeStop={(e, direction, ref, delta, position) => {
                    const w = parseFloat(ref.style.width || "0");
                    const h = parseFloat(ref.style.height || "0");
                    handleResizeStop(id, w, h, position);
                  }}
                  style={{ zIndex: 50, pointerEvents: "auto" }}
                  className="absolute"
                  enableResizing={{
                    top: true,
                    right: true,
                    bottom: true,
                    left: true,
                    topRight: true,
                    bottomRight: true,
                    bottomLeft: true,
                    topLeft: true,
                  }}
                >
                  <div
                    style={{
                      width: "100%",
                      height: "100%",
                      background: "rgba(0,0,0,0.45)",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      padding: 6,
                      boxSizing: "border-box",
                      borderRadius: 6,
                    }}
                  >
                    {o.type === "image" && o.imageUrl ? (
                      <div style={{ position: "relative", width: "100%", height: "100%" }}>
                        {/* ensure image is rendered, not text */}
                        <img
                          src={o.imageUrl}
                          alt="overlay"
                          style={{
                            width: "100%",
                            height: "100%",
                            objectFit: "contain",
                            display: "block",
                          }}
                        />
                        <button
                          onClick={() => handleDelete(id)}
                          style={{
                            position: "absolute",
                            top: 4,
                            right: 4,
                            background: "transparent",
                            color: "#ffbbbb",
                            border: "none",
                            cursor: "pointer",
                          }}
                        >
                          ✖
                        </button>
                      </div>
                    ) : (
                      <div style={{ position: "relative", width: "100%" }}>
                        <input
                          value={o.content ?? ""}
                          onChange={(e) => handleContentChange(id, e.target.value)}
                          style={{
                            width: "100%",
                            background: "transparent",
                            border: "none",
                            color: "white",
                            outline: "none",
                            fontSize: 14,
                          }}
                        />
                        <button
                          onClick={() => handleDelete(id)}
                          style={{
                            position: "absolute",
                            top: 4,
                            right: 4,
                            background: "transparent",
                            color: "#ffbbbb",
                            border: "none",
                            cursor: "pointer",
                          }}
                        >
                          ✖
                        </button>
                      </div>
                    )}
                  </div>
                </Rnd>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="mt-4 text-gray-600">Paste an RTSP URL and click "Start Stream".</div>
      )}
    </div>
  );
}
