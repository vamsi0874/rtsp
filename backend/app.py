from flask import Flask, jsonify, request, send_from_directory, make_response
from flask_pymongo import PyMongo
from bson import ObjectId
from flask_cors import CORS
from werkzeug.utils import secure_filename

import subprocess
import os
import sys
import time

app = Flask(__name__)
CORS(app)

app.config["MONGO_URI"] = "mongodb://localhost:27017/livestream"
mongo = PyMongo(app)

STREAM_DIR = "stream"
os.makedirs(STREAM_DIR, exist_ok=True)

UPLOAD_DIR = "uploads"
os.makedirs(UPLOAD_DIR, exist_ok=True)

# Upload logo (returns imageUrl and image_url)
@app.route("/api/upload-logo", methods=["POST"])
def upload_logo():
    if "file" not in request.files:
        return jsonify({"error": "No file provided"}), 400

    file = request.files["file"]
    if file.filename == "":
        return jsonify({"error": "Empty filename"}), 400
    print("filename", file.filename)
    filename = secure_filename(file.filename)
    unique_name = f"{int(time.time())}_{filename}"
    filepath = os.path.join(UPLOAD_DIR, unique_name)
    try:
        file.save(filepath)
    except Exception as e:
        return jsonify({"error": "Failed to save file", "detail": str(e)}), 500

    image_url = f"http://127.0.0.1:5000/uploads/{unique_name}"
    return jsonify({"imageUrl": image_url, "image_url": image_url}), 201

# Serve uploaded images with no-cache headers
@app.route("/uploads/<path:filename>")
def serve_upload(filename):
    resp = make_response(send_from_directory(UPLOAD_DIR, filename))
    resp.headers["Cache-Control"] = "no-cache, no-store, must-revalidate"
    resp.headers["Pragma"] = "no-cache"
    resp.headers["Expires"] = "0"
    return resp

# Serve HLS files (m3u8 / ts) with no-cache headers to ensure playlist refresh
@app.route('/stream/<path:filename>')
def stream(filename):
    resp = make_response(send_from_directory(STREAM_DIR, filename))
    resp.headers["Cache-Control"] = "no-cache, no-store, must-revalidate"
    resp.headers["Pragma"] = "no-cache"
    resp.headers["Expires"] = "0"
    return resp

# Helper defaults
def default_position():
    return {"x": 50, "y": 50}

def default_size():
    return {"width": 150, "height": 50}

def build_overlay_doc(data):
    image_url = data.get("imageUrl") or data.get("image_url")
    content = data.get("content") or data.get("text") or ""
    overlay_type = data.get("type")
    if not overlay_type:
        overlay_type = "image" if image_url else "text"

    return {
        "type": overlay_type,
        "content": content,
        "imageUrl": image_url,
        "image_url": image_url,
        "position": data.get("position", default_position()),
        "size": data.get("size", default_size()),
    }

# Start RTSP -> HLS conversion (asynchronously)
@app.route("/api/start-stream", methods=["POST"])
def start_stream():
    data = request.json or {}
    rtsp_url = data.get("rtsp_url")
    if not rtsp_url:
        return jsonify({"error": "RTSP URL required"}), 400

    output_m3u8 = os.path.join(STREAM_DIR, "stream.m3u8")
    for f in os.listdir(STREAM_DIR):
        if f.endswith(".ts") or f.endswith(".m3u8"):
            try:
                os.remove(os.path.join(STREAM_DIR, f))
            except Exception:
                pass

    cmd = [
        "ffmpeg",
        "-rtsp_transport", "tcp",
        "-i", rtsp_url,
        "-c:v", "libx264",
        "-preset", "veryfast",
        "-g", "50",
        "-sc_threshold", "0",
        "-f", "hls",
        "-hls_time", "2",
        "-hls_list_size", "5",
        "-hls_flags", "delete_segments+omit_endlist",
        output_m3u8
    ]

    try:
        if sys.platform.startswith("win"):
            subprocess.run(["taskkill", "/F", "/IM", "ffmpeg.exe"], stderr=subprocess.DEVNULL)
        else:
            subprocess.run(["pkill", "-f", "ffmpeg"], stderr=subprocess.DEVNULL)
    except Exception:
        pass

    try:
        if sys.platform.startswith("win"):
            proc = subprocess.Popen(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, shell=False)
        else:
            proc = subprocess.Popen(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
    except Exception as e:
        return jsonify({"error": "Failed to start ffmpeg", "detail": str(e)}), 500

    stream_url = f"http://127.0.0.1:5000/stream/stream.m3u8"
    return jsonify({"stream_url": stream_url, "pid": proc.pid})

# CRUD APIs for overlays
@app.route('/api/overlays', methods=['GET', 'POST'])
def overlays():
    if request.method == 'POST':
        data = request.json or {}
        overlay_doc = build_overlay_doc(data)
        result = mongo.db.overlays.insert_one(overlay_doc)
        overlay_doc["_id"] = str(result.inserted_id)
        return jsonify(overlay_doc), 201

    docs = list(mongo.db.overlays.find())
    overlays_out = []
    for d in docs:
        overlays_out.append({
            "_id": str(d.get("_id")),
            "type": d.get("type", "text"),
            "content": d.get("content", ""),
            "imageUrl": d.get("imageUrl") or d.get("image_url") or None,
            "image_url": d.get("imageUrl") or d.get("image_url") or None,
            "position": d.get("position", default_position()),
            "size": d.get("size", default_size())
        })
    return jsonify(overlays_out)

@app.route('/api/overlays/<id>', methods=['PUT', 'DELETE'])
def overlay(id):
    try:
        oid = ObjectId(id)
    except Exception:
        return jsonify({"error": "Invalid overlay id"}), 400

    if request.method == 'PUT':
        data = request.json or {}
        update_doc = {}
        if "type" in data:
            update_doc["type"] = data["type"]
        if "content" in data:
            update_doc["content"] = data["content"]
        if "position" in data:
            update_doc["position"] = data["position"]
        if "size" in data:
            update_doc["size"] = data["size"]
        if "imageUrl" in data:
            update_doc["imageUrl"] = data["imageUrl"]
            update_doc["image_url"] = data["imageUrl"]
        if "image_url" in data:
            update_doc["imageUrl"] = data["image_url"]
            update_doc["image_url"] = data["image_url"]

        if update_doc:
            mongo.db.overlays.update_one({'_id': oid}, {'$set': update_doc})

        updated = mongo.db.overlays.find_one({'_id': oid})
        if not updated:
            return jsonify({"error": "Overlay not found"}), 404

        return jsonify({
            "_id": str(updated["_id"]),
            "type": updated.get("type", "text"),
            "content": updated.get("content", ""),
            "imageUrl": updated.get("imageUrl") or updated.get("image_url") or None,
            "image_url": updated.get("imageUrl") or updated.get("image_url") or None,
            "position": updated.get("position", default_position()),
            "size": updated.get("size", default_size())
        })

    mongo.db.overlays.delete_one({'_id': oid})
    return jsonify({"msg": "Overlay deleted"})

if __name__ == '__main__':
    app.run(debug=True, host="0.0.0.0", port=5000)
