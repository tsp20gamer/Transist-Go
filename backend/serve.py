"""Run one backend worker. Also accepts the preview daemon's host/port flags."""
import argparse
import uvicorn

parser = argparse.ArgumentParser()
parser.add_argument("--host", default="127.0.0.1")
parser.add_argument("--port", type=int, default=3000)
args, _ = parser.parse_known_args()
uvicorn.run("backend.app:app", host=args.host, port=args.port, workers=1, access_log=False)
