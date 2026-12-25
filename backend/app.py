import os
import io
import re
import csv
import hmac
import json
import uuid
import time
import base64
import difflib
import hashlib
import zipfile
import datetime
import threading
import urllib.request
import urllib.error
import urllib.parse
import xml.etree.ElementTree as ET
from xml.sax.saxutils import escape as xml_escape
from flask import Flask, request, jsonify, send_file, make_response, g
from flask_cors import CORS

try:
    import requests
except ImportError:
    requests = None

# Import python-docx for dynamic in-memory document generation
try:
    import docx
except ImportError:
    docx = None

# Import google-genai for chatbot proxy
try:
    from google import genai
    from google.genai import types as genai_types
except ImportError:
    genai = None
    genai_types = None

import firebase_admin
from firebase_admin import auth, credentials, firestore

app = Flask(__name__)

# Configure CORS for live Vercel deployment, custom CORS_ORIGINS, and Capacitor Android WebView origins
ALLOWED_CORS_ORIGINS = [
    "https://vijayabharathischool-rkyr.vercel.app",
    "https://localhost",
    "http://localhost",
    "capacitor://localhost",
    re.compile(r"^https://.*\.vercel\.app$"),
    re.compile(r"^http://(localhost|127\.0\.0\.1)(:\d+)?$"),
]

for env_var in ("CORS_ORIGINS", "FRONTEND_URL", "VERCEL_URL"):
    raw_val = os.environ.get(env_var, "").strip()
    if not raw_val:
        continue
    for item in raw_val.split(","):
        origin = item.strip().rstrip("/")
        if not origin:
            continue
        if env_var == "VERCEL_URL" and not origin.startswith("http"):
            origin = f"https://{origin}"
        if origin not in ALLOWED_CORS_ORIGINS:
            ALLOWED_CORS_ORIGINS.append(origin)

CORS(
    app,
    resources={r"/*": {"origins": ALLOWED_CORS_ORIGINS}},
    allow_headers=["Content-Type", "Authorization", "X-Admin-Password", "X-ERP-Token"],
    methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
)

# Initialize Firebase Admin SDK from FIREBASE_SERVICE_ACCOUNT_JSON env var or local credentials
firestore_db = None

try:
    firebase_app = firebase_admin.get_app()
except ValueError:
    firebase_app = None
    sa_json = os.environ.get("FIREBASE_SERVICE_ACCOUNT_JSON", "").strip()
    if sa_json:
        try:
            if (sa_json.startswith("'") and sa_json.endswith("'")) or (
                sa_json.startswith('"') and sa_json.endswith('"')
            ):
                inner = sa_json[1:-1].strip()
                if inner.startswith("{"):
                    sa_json = inner
            sa_info = json.loads(sa_json, strict=False)
            if isinstance(sa_info, str):
                sa_info = json.loads(sa_info, strict=False)
            if isinstance(sa_info, dict) and isinstance(sa_info.get("private_key"), str):
                sa_info["private_key"] = sa_info["private_key"].replace("\\n", "\n")
            cred = credentials.Certificate(sa_info)
            firebase_app = firebase_admin.initialize_app(cred)
            print("Firebase Admin SDK initialized from FIREBASE_SERVICE_ACCOUNT_JSON.")
        except Exception as e:
            print(f"Warning: Failed to initialize Firebase Admin from FIREBASE_SERVICE_ACCOUNT_JSON: {e}")
    else:
        try:
            firebase_app = firebase_admin.initialize_app()
            print("Firebase Admin SDK initialized with default credentials.")
        except Exception as e:
            print(f"Warning: Firebase Admin SDK could not be initialized: {e}")

if firebase_app is not None:
    try:
        # Only bind Firestore client when credentials / project configuration exist
        if (
            os.environ.get("FIREBASE_SERVICE_ACCOUNT_JSON")
            or os.environ.get("GOOGLE_APPLICATION_CREDENTIALS")
            or firebase_app.project_id
        ):
            firestore_db = firestore.client(app=firebase_app)
            print("Cloud Firestore client initialized successfully.")
    except Exception as e:
        firestore_db = None
        print(f"Warning: Cloud Firestore unavailable, using local/tmp storage: {e}")

# Re-entrant thread safety lock for file and state operations
file_lock = threading.RLock()

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
TMP_DATA_DIR = os.path.join("/tmp", "vbhs_data")
AUDIT_LOGS_TMP_DIR = os.path.join(TMP_DATA_DIR, "audit_logs")
DEFAULT_SCHOOL_PHONE = "+91 8571 223047"
ADMIN_PASSWORD = os.environ.get("ADMIN_PASSWORD", "").strip()

# ==============================================================================
# HARDCODED PRINCIPAL CREDENTIALS (Teachers are managed in Firestore: erp_teachers)
# ==============================================================================
HARDCODED_ERP_PRINCIPAL = {
    "username": "principal",
    "password": os.environ.get("ADMIN_PASSWORD") or "vbhs2026",
    "name": "Principal Office",
    "title": "Principal / Admin",
    "role": "principal",
    "assignedGrade": "",
    "assignedSection": "",
}

VALID_CLASSES = [
    "LKG", "UKG",
    "Class 1", "Class 2", "Class 3", "Class 4", "Class 5",
    "Class 6", "Class 7", "Class 8", "Class 9", "Class 10"
]

DEFAULT_ADMISSIONS_CLOSED_MESSAGE = (
    "Admissions are currently closed. Please check back later or contact the school office."
)

PRIMARY_GEMINI_MODEL = "gemini-3.5-flash-lite"
FALLBACK_GEMINI_MODEL = "gemini-3.8-flash"

DEFAULT_IIT_SEATS = {
    "Class 6": {"total": 10, "allocated": 0},
    "Class 7": {"total": 10, "allocated": 0},
    "Class 8": {"total": 10, "allocated": 0},
    "Class 9": {"total": 10, "allocated": 0},
}

DEFAULT_SEATS_MAP = {
    "LKG": {"availableSeats": 5, "status": "Seats Filling Fast"},
    "UKG": {"availableSeats": 0, "status": "House Full"},
    "Class 1": {"availableSeats": 20, "status": "Admissions Open"},
    "Class 2": {"availableSeats": 12, "status": "Admissions Open"},
    "Class 3": {"availableSeats": 8, "status": "Admissions Open"},
    "Class 4": {"availableSeats": 2, "status": "Seats Filling Fast"},
    "Class 5": {"availableSeats": 15, "status": "Admissions Open"},
    "Class 6": {"availableSeats": 10, "status": "Admissions Open"},
    "Class 7": {"availableSeats": 25, "status": "Admissions Open"},
    "Class 8": {"availableSeats": 3, "status": "Seats Filling Fast"},
    "Class 9": {"availableSeats": 0, "status": "House Full"},
    "Class 10": {"availableSeats": 0, "status": "House Full"},
}

INITIAL_ADMISSIONS = [
    {
        "id": "adm_001",
        "studentName": "Aditya Vardhan",
        "guardianName": "Ramesh Babu",
        "phone": "+91 98450 12345",
        "grade": "Class 6",
        "submissionDate": "2026-05-28T09:15:00Z",
        "photoUrl": "https://images.unsplash.com/photo-1597524490812-70b741040854?auto=format&fit=crop&q=80&w=300",
        "birthDate": "2014-11-05",
        "email": "ramesh.b@gmail.com",
        "address": "12-34-A, Nehru Bazar, Madanapalle",
        "status": "Pending Review",
    },
    {
        "id": "adm_002",
        "studentName": "Meera Krishnan",
        "guardianName": "Krishnan Nair",
        "phone": "+91 94440 56789",
        "grade": "Class 1",
        "submissionDate": "2026-05-27T14:30:00Z",
        "photoUrl": "https://images.unsplash.com/photo-1544717305-2782549b5136?auto=format&fit=crop&q=80&w=300",
        "birthDate": "2020-04-10",
        "email": "krishnan.nair@hotmail.com",
        "address": "SF-4, Green Meadows, Kadiri Road, Madanapalle",
        "status": "Pending Review",
    },
]

INITIAL_CONTACT_MESSAGES = [
    {
        "id": "msg_001",
        "name": "Kiran Kumar",
        "email": "kiran@gmail.com",
        "phone": "+91 9988776655",
        "subject": "Admission Fees Inquiry",
        "message": "Could you please share the fee structure for Class 5 admission for the academic year 2026?",
        "timestamp": "2026-05-30T10:00:00Z",
    },
    {
        "id": "msg_002",
        "name": "Saritha Reddy",
        "email": "saritha@outlook.com",
        "phone": "+91 9876543210",
        "subject": "School Transport Route",
        "message": "Does the school bus route cover the Kadiri Road area? Please let me know.",
        "timestamp": "2026-05-29T15:30:00Z",
    },
]

INITIAL_NOTICES = [
    {
        "id": "not_001",
        "title": "Annual Board Exam Timetable 2026",
        "date": "2026-05-29",
        "category": "Exam",
        "content": "Timetable for Class 10 board examinations is available. Exams start June 8th.",
        "description": "Timetable for Class 10 board examinations is available. Exams start June 8th.",
        "createdAt": "2026-05-29T09:00:00Z",
    },
    {
        "id": "not_002",
        "title": "Summer Vacation Announcement",
        "date": "2026-05-24",
        "category": "Holiday",
        "content": "School will close for summer holidays starting June 12, 2026. Reopening on July 15, 2026.",
        "description": "School will close for summer holidays starting June 12, 2026. Reopening on July 15, 2026.",
        "createdAt": "2026-05-24T09:00:00Z",
    },
    {
        "id": "not_003",
        "title": "Uniform Distribution Guidelines",
        "date": "2026-05-18",
        "category": "Circular",
        "content": "New academic uniforms are ready for pickup at the school store. House T-shirts will be issued next week.",
        "description": "New academic uniforms are ready for pickup at the school store. House T-shirts will be issued next week.",
        "createdAt": "2026-05-18T09:00:00Z",
    },
    {
        "id": "not_004",
        "title": "Parent-Teacher Association Meet",
        "date": "2026-05-10",
        "category": "Event",
        "content": "Term-end PTA meeting scheduled for June 2nd, 09:30 AM in the primary school assembly hall.",
        "description": "Term-end PTA meeting scheduled for June 2nd, 09:30 AM in the primary school assembly hall.",
        "createdAt": "2026-05-10T09:00:00Z",
    },
]

SEATS_FILE = os.path.join(BASE_DIR, "seats.json")
SETTINGS_FILE = os.path.join(BASE_DIR, "settings.json")
ADMISSIONS_FILE = os.path.join(BASE_DIR, "admissions.json")
CONTACT_MESSAGES_FILE = os.path.join(BASE_DIR, "contact_messages.json")
DOCX_FILE = os.path.join(BASE_DIR, "Admissions_2026.docx")

_seeded_collections = set()


# --- Local / Read-Only /tmp Storage Helpers ---

def _resolve_read_path(filename):
    tmp_path = os.path.join(TMP_DATA_DIR, filename)
    if os.path.exists(tmp_path):
        return tmp_path
    return os.path.join(BASE_DIR, filename)


def _read_bundled_json(filename, default_value):
    path = os.path.join(BASE_DIR, filename)
    if os.path.exists(path):
        try:
            with open(path, "r", encoding="utf-8") as f:
                return json.load(f)
        except Exception:
            pass
    return default_value


def _read_bundled_text(filename, default_value=""):
    path = os.path.join(BASE_DIR, filename)
    if os.path.exists(path):
        try:
            with open(path, "r", encoding="utf-8") as f:
                return f.read()
        except Exception:
            pass
    return default_value


def _write_text_safe(filename, content):
    primary_path = os.path.join(BASE_DIR, filename)
    try:
        with open(primary_path, "w", encoding="utf-8") as f:
            f.write(content)
        return True
    except OSError:
        os.makedirs(TMP_DATA_DIR, exist_ok=True)
        tmp_path = os.path.join(TMP_DATA_DIR, filename)
        with open(tmp_path, "w", encoding="utf-8") as f:
            f.write(content)
        return True


def _write_json_safe(filename, data):
    return _write_text_safe(filename, json.dumps(data, indent=2))


def _read_json_safe(filename, default_value):
    path = _resolve_read_path(filename)
    if os.path.exists(path):
        try:
            with open(path, "r", encoding="utf-8") as f:
                return json.load(f)
        except Exception:
            return default_value
    return default_value


# --- Firestore Seeding Helpers ---

def _ensure_collection_seeded(collection_name, filename, default_items):
    if firestore_db is None or collection_name in _seeded_collections:
        return

    with file_lock:
        if collection_name in _seeded_collections:
            return
        try:
            seed_ref = firestore_db.collection("school_config").document("seed_status")
            seed_snap = seed_ref.get()
            seed_flag = f"{collection_name}_seeded"
            if seed_snap.exists and seed_snap.to_dict().get(seed_flag):
                _seeded_collections.add(collection_name)
                return

            col_ref = firestore_db.collection(collection_name)
            existing = list(col_ref.limit(1).stream())
            if not existing:
                seed_items = _read_bundled_json(filename, default_items)
                if isinstance(seed_items, list) and seed_items:
                    for i in range(0, len(seed_items), 400):
                        batch = firestore_db.batch()
                        for idx, item in enumerate(seed_items[i : i + 400]):
                            if not isinstance(item, dict):
                                continue
                            doc_id = str(item.get("id") or f"{collection_name}_{i + idx}")
                            doc_payload = dict(item)
                            doc_payload["id"] = doc_id
                            batch.set(col_ref.document(doc_id), doc_payload)
                        batch.commit()

            seed_ref.set({seed_flag: True}, merge=True)
            _seeded_collections.add(collection_name)
        except Exception as e:
            print(f"Warning: Failed seeding Firestore collection {collection_name}: {e}")


def _no_store_json(payload, status=200):
    response = make_response(jsonify(payload), status)
    response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate"
    return response


def _generate_reference_code(existing_admissions=None):
    existing_codes = set()
    if isinstance(existing_admissions, list):
        for adm in existing_admissions:
            if isinstance(adm, dict):
                if adm.get("referenceCode"):
                    existing_codes.add(str(adm["referenceCode"]))
                if adm.get("id"):
                    existing_codes.add(str(adm["id"]))

    for _ in range(10):
        candidate = f"VBHS-{uuid.uuid4().hex[:6].upper()}"
        if candidate not in existing_codes:
            return candidate
    return f"VBHS-{uuid.uuid4().hex[:8].upper()}"


# --- Settings Dataset ---

def _normalize_settings(data):
    if not isinstance(data, dict):
        data = {}
    if "iit_seats" not in data or not isinstance(data["iit_seats"], dict):
        data["iit_seats"] = json.loads(json.dumps(DEFAULT_IIT_SEATS))
    if "approvePublicGalleryPosts" not in data:
        data["approvePublicGalleryPosts"] = True
    if "admissions_open" not in data or not isinstance(data["admissions_open"], bool):
        data["admissions_open"] = bool(data.get("admissions_open", True))
    closed_msg = data.get("admissions_closed_message")
    if not isinstance(closed_msg, str) or not closed_msg.strip():
        data["admissions_closed_message"] = DEFAULT_ADMISSIONS_CLOSED_MESSAGE
    else:
        data["admissions_closed_message"] = closed_msg.strip()
    return data


def load_settings():
    with file_lock:
        default_settings = _normalize_settings({})
        if firestore_db is not None:
            try:
                doc_ref = firestore_db.collection("school_config").document("settings")
                snap = doc_ref.get()
                if snap.exists:
                    return _normalize_settings(snap.to_dict())
                seeded = _normalize_settings(_read_bundled_json("settings.json", default_settings))
                doc_ref.set(seeded)
                return seeded
            except Exception as e:
                print(f"Warning: Firestore load_settings failed, falling back: {e}")

        if not os.path.exists(_resolve_read_path("settings.json")):
            return default_settings
        data = _read_json_safe("settings.json", default_settings)
        return _normalize_settings(data)


def save_settings(settings):
    with file_lock:
        normalized = _normalize_settings(settings)
        if firestore_db is not None:
            try:
                firestore_db.collection("school_config").document("settings").set(normalized, merge=True)
                return True
            except Exception as e:
                print(f"Warning: Firestore save_settings failed, falling back: {e}")

        try:
            return _write_json_safe("settings.json", normalized)
        except Exception:
            return False


# --- Seats Dataset ---

def _normalize_seats(data):
    if not isinstance(data, dict) or len(data) == 0:
        return None
    first_val = next(iter(data.values()))
    if isinstance(first_val, int):
        converted = {}
        for cls, count in data.items():
            status = "Admissions Open"
            if count == 0:
                status = "House Full"
            elif count <= 5:
                status = "Seats Filling Fast"
            converted[cls] = {"availableSeats": count, "status": status}
        return converted
    return data


def load_seats():
    with file_lock:
        if firestore_db is not None:
            try:
                doc_ref = firestore_db.collection("school_config").document("seats")
                snap = doc_ref.get()
                if snap.exists:
                    normalized = _normalize_seats(snap.to_dict())
                    if normalized is not None:
                        return normalized
                bundled = _normalize_seats(_read_bundled_json("seats.json", DEFAULT_SEATS_MAP))
                seeded = bundled if bundled is not None else json.loads(json.dumps(DEFAULT_SEATS_MAP))
                doc_ref.set(seeded)
                return seeded
            except Exception as e:
                print(f"Warning: Firestore load_seats failed, falling back: {e}")

        read_path = _resolve_read_path("seats.json")
        if not os.path.exists(read_path):
            seeded = json.loads(json.dumps(DEFAULT_SEATS_MAP))
            try:
                _write_json_safe("seats.json", seeded)
            except Exception:
                pass
            return seeded

        try:
            with open(read_path, "r", encoding="utf-8") as f:
                data = json.load(f)
            normalized = _normalize_seats(data)
            if normalized is None:
                seeded = json.loads(json.dumps(DEFAULT_SEATS_MAP))
                _write_json_safe("seats.json", seeded)
                return seeded
            if normalized != data:
                _write_json_safe("seats.json", normalized)
            return normalized
        except Exception:
            seeded = json.loads(json.dumps(DEFAULT_SEATS_MAP))
            try:
                _write_json_safe("seats.json", seeded)
            except Exception:
                pass
            return seeded


def save_seats(seats):
    with file_lock:
        if firestore_db is not None:
            try:
                firestore_db.collection("school_config").document("seats").set(seats)
                return
            except Exception as e:
                print(f"Warning: Firestore save_seats failed, falling back: {e}")

        _write_json_safe("seats.json", seats)


# --- Admissions Dataset ---

def load_admissions():
    with file_lock:
        if firestore_db is not None:
            try:
                _ensure_collection_seeded("admissions", "admissions.json", INITIAL_ADMISSIONS)
                records = []
                for doc_snap in firestore_db.collection("admissions").stream():
                    item = doc_snap.to_dict() or {}
                    item.setdefault("id", doc_snap.id)
                    if not item.get("referenceCode"):
                        item["referenceCode"] = str(item.get("id") or doc_snap.id)
                    records.append(item)
                records.sort(key=lambda x: str(x.get("submissionDate", "")), reverse=True)
                return records
            except Exception as e:
                print(f"Warning: Firestore load_admissions failed, falling back: {e}")

        read_path = _resolve_read_path("admissions.json")
        if not os.path.exists(read_path):
            seeded = json.loads(json.dumps(INITIAL_ADMISSIONS))
            for item in seeded:
                if not item.get("referenceCode"):
                    item["referenceCode"] = str(item.get("id", ""))
            try:
                _write_json_safe("admissions.json", seeded)
            except Exception:
                pass
            return seeded

        data = _read_json_safe("admissions.json", [])
        if not isinstance(data, list):
            return []
        for item in data:
            if isinstance(item, dict) and not item.get("referenceCode"):
                item["referenceCode"] = str(item.get("id", ""))
        return data


def save_admissions(admissions):
    with file_lock:
        _write_json_safe("admissions.json", admissions)


def add_admission_record(new_record):
    with file_lock:
        if firestore_db is not None:
            try:
                _ensure_collection_seeded("admissions", "admissions.json", INITIAL_ADMISSIONS)
                firestore_db.collection("admissions").document(new_record["id"]).set(new_record)
                return
            except Exception as e:
                print(f"Warning: Firestore add_admission_record failed, falling back: {e}")

        admissions = load_admissions()
        admissions.insert(0, new_record)
        save_admissions(admissions)


def update_admission_status_record(admission_id, new_status):
    with file_lock:
        admissions = load_admissions()
        target_adm = next((adm for adm in admissions if adm.get("id") == admission_id), None)
        if not target_adm:
            return False, None

        old_status = target_adm.get("status", "Pending Review")
        if old_status != new_status and target_adm.get("stream") == "IIT_FOUNDATION":
            grade = target_adm.get("grade")
            if new_status == "Approved" and old_status != "Approved":
                settings = load_settings()
                iit_map = settings.setdefault("iit_seats", {})
                class_iit = iit_map.setdefault(grade, {"total": 10, "allocated": 0})
                total = class_iit.get("total", 10)
                allocated = class_iit.get("allocated", 0)
                if allocated >= total:
                    return None, f"Cannot approve: IIT Foundation track seats are full for {grade}"
                class_iit["allocated"] = allocated + 1
                save_settings(settings)
            elif old_status == "Approved" and new_status != "Approved":
                settings = load_settings()
                iit_map = settings.setdefault("iit_seats", {})
                class_iit = iit_map.setdefault(grade, {"total": 10, "allocated": 0})
                allocated = class_iit.get("allocated", 0)
                class_iit["allocated"] = max(0, allocated - 1)
                save_settings(settings)

        if firestore_db is not None:
            try:
                firestore_db.collection("admissions").document(admission_id).update({"status": new_status})
                return True, None
            except Exception as e:
                print(f"Warning: Firestore update_admission_status failed, falling back: {e}")

        target_adm["status"] = new_status
        save_admissions(admissions)
        return True, None


def delete_admission_record(admission_id):
    with file_lock:
        admissions = load_admissions()
        target_adm = next((adm for adm in admissions if adm.get("id") == admission_id), None)
        if not target_adm:
            return False

        if target_adm.get("stream") == "IIT_FOUNDATION" and target_adm.get("status") == "Approved":
            grade = target_adm.get("grade")
            settings = load_settings()
            iit_map = settings.setdefault("iit_seats", {})
            class_iit = iit_map.setdefault(grade, {"total": 10, "allocated": 0})
            allocated = class_iit.get("allocated", 0)
            class_iit["allocated"] = max(0, allocated - 1)
            save_settings(settings)

        if firestore_db is not None:
            try:
                firestore_db.collection("admissions").document(admission_id).delete()
                return True
            except Exception as e:
                print(f"Warning: Firestore delete_admission failed, falling back: {e}")

        remaining = [adm for adm in admissions if adm.get("id") != admission_id]
        save_admissions(remaining)
        return True


# --- Website Data Dataset ---

def load_website_data():
    with file_lock:
        if firestore_db is not None:
            try:
                doc_ref = firestore_db.collection("school_config").document("website_data")
                snap = doc_ref.get()
                if snap.exists:
                    return str((snap.to_dict() or {}).get("content", ""))
                seeded_text = _read_bundled_text("website_data.json", "")
                doc_ref.set({"content": seeded_text})
                return seeded_text
            except Exception as e:
                print(f"Warning: Firestore load_website_data failed, falling back: {e}")

        path = _resolve_read_path("website_data.json")
        if os.path.exists(path):
            try:
                with open(path, "r", encoding="utf-8") as f:
                    return f.read()
            except Exception:
                pass
        return ""


def save_website_data(content):
    with file_lock:
        if firestore_db is not None:
            try:
                firestore_db.collection("school_config").document("website_data").set({"content": content})
                return
            except Exception as e:
                print(f"Warning: Firestore save_website_data failed, falling back: {e}")

        _write_text_safe("website_data.json", content)


def _resolve_school_phone():
    try:
        raw = load_website_data()
        if raw:
            parsed = json.loads(raw)
            if isinstance(parsed, dict):
                contact = parsed.get("contact")
                if isinstance(contact, dict) and str(contact.get("phone") or "").strip():
                    return str(contact.get("phone")).strip()
                if str(parsed.get("phone") or "").strip():
                    return str(parsed.get("phone")).strip()
    except Exception:
        pass
    return DEFAULT_SCHOOL_PHONE


# --- Contact Messages Dataset ---

def load_contact_messages():
    with file_lock:
        if firestore_db is not None:
            try:
                _ensure_collection_seeded("contact_messages", "contact_messages.json", INITIAL_CONTACT_MESSAGES)
                messages = []
                for doc_snap in firestore_db.collection("contact_messages").stream():
                    item = doc_snap.to_dict() or {}
                    item.setdefault("id", doc_snap.id)
                    messages.append(item)
                return messages
            except Exception as e:
                print(f"Warning: Firestore load_contact_messages failed, falling back: {e}")

        read_path = _resolve_read_path("contact_messages.json")
        if not os.path.exists(read_path):
            seeded = json.loads(json.dumps(INITIAL_CONTACT_MESSAGES))
            try:
                _write_json_safe("contact_messages.json", seeded)
            except Exception:
                pass
            return seeded

        data = _read_json_safe("contact_messages.json", [])
        return data if isinstance(data, list) else []


def save_contact_messages(messages):
    with file_lock:
        _write_json_safe("contact_messages.json", messages)


def add_contact_message_record(new_message):
    with file_lock:
        if firestore_db is not None:
            try:
                _ensure_collection_seeded("contact_messages", "contact_messages.json", INITIAL_CONTACT_MESSAGES)
                firestore_db.collection("contact_messages").document(new_message["id"]).set(new_message)
                return
            except Exception as e:
                print(f"Warning: Firestore add_contact_message failed, falling back: {e}")

        messages = load_contact_messages()
        messages.append(new_message)
        save_contact_messages(messages)


def delete_contact_message_record(message_id):
    with file_lock:
        if firestore_db is not None:
            try:
                _ensure_collection_seeded("contact_messages", "contact_messages.json", INITIAL_CONTACT_MESSAGES)
                doc_ref = firestore_db.collection("contact_messages").document(message_id)
                if not doc_ref.get().exists:
                    return False
                doc_ref.delete()
                return True
            except Exception as e:
                print(f"Warning: Firestore delete_contact_message failed, falling back: {e}")

        messages = load_contact_messages()
        filtered = [m for m in messages if m.get("id") != message_id]
        if len(filtered) < len(messages):
            save_contact_messages(filtered)
            return True
        return False


# --- Gallery Memories Dataset ---

def load_gallery_memories():
    with file_lock:
        if firestore_db is not None:
            try:
                _ensure_collection_seeded("gallery_memories", "gallery_memories.json", [])
                memories = []
                for doc_snap in firestore_db.collection("gallery_memories").stream():
                    item = doc_snap.to_dict() or {}
                    item.setdefault("id", doc_snap.id)
                    memories.append(item)
                return memories
            except Exception as e:
                print(f"Warning: Firestore load_gallery_memories failed, falling back: {e}")

        data = _read_json_safe("gallery_memories.json", [])
        return data if isinstance(data, list) else []


def save_gallery_memories(memories):
    with file_lock:
        _write_json_safe("gallery_memories.json", memories)


def add_gallery_memory_record(new_memory):
    with file_lock:
        if firestore_db is not None:
            try:
                _ensure_collection_seeded("gallery_memories", "gallery_memories.json", [])
                firestore_db.collection("gallery_memories").document(new_memory["id"]).set(new_memory)
                return
            except Exception as e:
                print(f"Warning: Firestore add_gallery_memory failed, falling back: {e}")

        memories = load_gallery_memories()
        memories.append(new_memory)
        save_gallery_memories(memories)


def update_gallery_memory_status_record(memory_id, new_status):
    with file_lock:
        if firestore_db is not None:
            try:
                _ensure_collection_seeded("gallery_memories", "gallery_memories.json", [])
                doc_ref = firestore_db.collection("gallery_memories").document(memory_id)
                if not doc_ref.get().exists:
                    return False
                doc_ref.update({"status": new_status})
                return True
            except Exception as e:
                print(f"Warning: Firestore update_gallery_memory failed, falling back: {e}")

        memories = load_gallery_memories()
        for m in memories:
            if m.get("id") == memory_id:
                m["status"] = new_status
                save_gallery_memories(memories)
                return True
        return False


def delete_gallery_memory_record(memory_id):
    with file_lock:
        if firestore_db is not None:
            try:
                _ensure_collection_seeded("gallery_memories", "gallery_memories.json", [])
                doc_ref = firestore_db.collection("gallery_memories").document(memory_id)
                if not doc_ref.get().exists:
                    return False
                doc_ref.delete()
                return True
            except Exception as e:
                print(f"Warning: Firestore delete_gallery_memory failed, falling back: {e}")

        memories = load_gallery_memories()
        new_memories = [m for m in memories if m.get("id") != memory_id]
        if len(new_memories) < len(memories):
            save_gallery_memories(new_memories)
            return True
        return False


# --- Notices Dataset ---

def _normalize_notice_record(raw_notice, fallback_id=""):
    item = dict(raw_notice or {})
    notice_id = str(item.get("id") or fallback_id or f"not_{uuid.uuid4().hex[:8]}")
    text = str(item.get("description") or item.get("message") or item.get("content") or "").strip()
    date_val = str(item.get("date") or "").strip()
    if not date_val:
        ist_now = datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=5, minutes=30)))
        date_val = ist_now.strftime("%Y-%m-%d")
    created_at = str(item.get("createdAt") or item.get("created_at") or "").strip()
    if not created_at:
        created_at = f"{date_val}T00:00:00Z"

    return {
        "id": notice_id,
        "category": str(item.get("category") or "CIRCULAR").strip(),
        "title": str(item.get("title") or "").strip(),
        "content": text,
        "description": text,
        "date": date_val,
        "createdAt": created_at,
    }


def load_notices():
    with file_lock:
        if firestore_db is not None:
            try:
                _ensure_collection_seeded("notices", "notices.json", INITIAL_NOTICES)
                records = []
                for doc_snap in firestore_db.collection("notices").stream():
                    records.append(_normalize_notice_record(doc_snap.to_dict(), doc_snap.id))
                records.sort(
                    key=lambda x: (str(x.get("date", "")), str(x.get("createdAt", ""))),
                    reverse=True,
                )
                return records
            except Exception as e:
                print(f"Warning: Firestore load_notices failed, falling back: {e}")

        read_path = _resolve_read_path("notices.json")
        if not os.path.exists(read_path):
            seeded = [_normalize_notice_record(item) for item in INITIAL_NOTICES]
            try:
                _write_json_safe("notices.json", seeded)
            except Exception:
                pass
            seeded.sort(
                key=lambda x: (str(x.get("date", "")), str(x.get("createdAt", ""))),
                reverse=True,
            )
            return seeded

        data = _read_json_safe("notices.json", [])
        if not isinstance(data, list):
            return []
        records = [_normalize_notice_record(item) for item in data if isinstance(item, dict)]
        records.sort(
            key=lambda x: (str(x.get("date", "")), str(x.get("createdAt", ""))),
            reverse=True,
        )
        return records


def save_notices(notices):
    with file_lock:
        _write_json_safe("notices.json", notices)


def add_notice_record(new_notice):
    with file_lock:
        normalized = _normalize_notice_record(new_notice)
        if firestore_db is not None:
            try:
                _ensure_collection_seeded("notices", "notices.json", INITIAL_NOTICES)
                firestore_db.collection("notices").document(normalized["id"]).set(normalized)
                return normalized
            except Exception as e:
                print(f"Warning: Firestore add_notice_record failed, falling back: {e}")

        notices = load_notices()
        notices.insert(0, normalized)
        save_notices(notices)
        return normalized


def update_notice_record(notice_id, updates):
    with file_lock:
        if firestore_db is not None:
            try:
                _ensure_collection_seeded("notices", "notices.json", INITIAL_NOTICES)
                doc_ref = firestore_db.collection("notices").document(notice_id)
                snap = doc_ref.get()
                if not snap.exists:
                    return None
                merged = _normalize_notice_record({**(snap.to_dict() or {}), **updates}, notice_id)
                doc_ref.set(merged)
                return merged
            except Exception as e:
                print(f"Warning: Firestore update_notice_record failed, falling back: {e}")

        notices = load_notices()
        for idx, item in enumerate(notices):
            if item.get("id") == notice_id:
                merged = _normalize_notice_record({**item, **updates}, notice_id)
                notices[idx] = merged
                save_notices(notices)
                return merged
        return None


def delete_notice_record(notice_id):
    with file_lock:
        if firestore_db is not None:
            try:
                _ensure_collection_seeded("notices", "notices.json", INITIAL_NOTICES)
                doc_ref = firestore_db.collection("notices").document(notice_id)
                if not doc_ref.get().exists:
                    return False
                doc_ref.delete()
                return True
            except Exception as e:
                print(f"Warning: Firestore delete_notice_record failed, falling back: {e}")

        notices = load_notices()
        remaining = [n for n in notices if n.get("id") != notice_id]
        if len(remaining) < len(notices):
            save_notices(remaining)
            return True
        return False


# --- Authentication Helpers ---

def verify_auth_token():
    erp_user = verify_erp_token()
    if erp_user and erp_user.get("role") == "principal":
        return True, erp_user

    auth_header = request.headers.get("Authorization")
    if auth_header and auth_header.startswith("Bearer "):
        token = auth_header.split("Bearer ", 1)[1].strip()
        if not token:
            return False, "Empty Bearer token"
        try:
            decoded_token = auth.verify_id_token(token)
            return True, decoded_token
        except Exception as e:
            return False, f"Token verification failed: {str(e)}"

    # Fallback: check server-configured ADMIN_PASSWORD via header/query/body
    admin_password = ADMIN_PASSWORD or os.environ.get("ADMIN_PASSWORD", "").strip()
    if admin_password:
        body_password = None
        if request.is_json:
            body_password = (request.get_json(silent=True) or {}).get("adminPassword")
        provided_password = (
            request.headers.get("X-Admin-Password")
            or request.args.get("adminPassword")
            or body_password
        )
        if provided_password is not None and hmac.compare_digest(
            str(provided_password).strip(), admin_password
        ):
            return True, "admin-password-user"

    return False, "Missing or invalid authorization credentials"


_AUDIT_SENSITIVE_KEY_RE = re.compile(
    r"(password|token|secret|api_?key|base64|photourl|birthcertificateurl|aadhaarurl|transfercertificateurl)",
    re.IGNORECASE,
)


def _actor_from_auth_result(result=None):
    if isinstance(result, dict):
        if result.get("role"):
            return result
        return {
            "username": result.get("email") or result.get("uid") or "admin",
            "name": result.get("name") or result.get("email") or "Website Admin",
            "role": "principal",
        }
    return {"username": "principal", "name": "Principal / Admin", "role": "principal"}


def _sanitize_audit_details(value, depth=0):
    if depth > 4:
        return "[truncated]"
    if isinstance(value, dict):
        out = {}
        for k, v in value.items():
            key_str = str(k)
            if _AUDIT_SENSITIVE_KEY_RE.search(key_str):
                continue
            out[key_str] = _sanitize_audit_details(v, depth + 1)
        return out
    if isinstance(value, list):
        if len(value) > 25:
            return [_sanitize_audit_details(x, depth + 1) for x in value[:25]] + [
                f"...({len(value) - 25} more)"
            ]
        return [_sanitize_audit_details(x, depth + 1) for x in value]
    if isinstance(value, str):
        if value.startswith("data:") and ";base64," in value[:80]:
            return "[omitted data-url]"
        if len(value) > 400:
            return value[:400] + "..."
        return value
    return value


def _append_audit_log_to_github(date_str, json_line):
    token = os.environ.get("GITHUB_TOKEN", "").strip()
    if not token:
        return
    repo = (
        os.environ.get("GITHUB_REPO", "jyothishy94-bot/VijayaBharathiSchool").strip()
        or "jyothishy94-bot/VijayaBharathiSchool"
    )
    branch = os.environ.get("GITHUB_BRANCH", "main").strip() or "main"
    api_url = f"https://api.github.com/repos/{repo}/contents/audit_logs/{date_str}.jsonl"
    headers = {
        "Authorization": f"Bearer {token}",
        "Accept": "application/vnd.github+json",
        "User-Agent": "VijayaBharathiSchool-AuditLogger/1.0",
        "Content-Type": "application/json",
    }

    for attempt in range(2):
        try:
            existing_text = ""
            sha = None
            get_req = urllib.request.Request(f"{api_url}?ref={branch}", headers=headers, method="GET")
            try:
                with urllib.request.urlopen(get_req, timeout=3.5) as resp:
                    payload = json.loads(resp.read().decode("utf-8"))
                    sha = payload.get("sha")
                    raw_b64 = str(payload.get("content") or "").replace("\n", "")
                    if raw_b64:
                        existing_text = base64.b64decode(raw_b64).decode("utf-8", errors="replace")
            except urllib.error.HTTPError as he:
                if he.code != 404:
                    return

            if existing_text and not existing_text.endswith("\n"):
                existing_text += "\n"
            updated_text = f"{existing_text}{json_line}\n"
            body = {
                "message": "chore(logs): append audit log [skip ci]",
                "content": base64.b64encode(updated_text.encode("utf-8")).decode("ascii"),
                "branch": branch,
            }
            if sha:
                body["sha"] = sha
            put_req = urllib.request.Request(
                api_url,
                data=json.dumps(body).encode("utf-8"),
                headers=headers,
                method="PUT",
            )
            with urllib.request.urlopen(put_req, timeout=4.0):
                return
        except urllib.error.HTTPError as he:
            if he.code == 409 and attempt == 0:
                continue
            return
        except Exception:
            return


def _log_audit_event(action, actor=None, target="", details=None, source=None):
    try:
        now_utc = datetime.datetime.now(datetime.timezone.utc)
        now_ist = now_utc.astimezone(datetime.timezone(datetime.timedelta(hours=5, minutes=30)))
        date_str = now_ist.strftime("%Y-%m-%d")
        actor_dict = actor if isinstance(actor, dict) else {}
        sanitized_details = _sanitize_audit_details(details) if details is not None else {}
        if source and isinstance(sanitized_details, dict) and "source" not in sanitized_details:
            sanitized_details["source"] = str(source)
        entry = {
            "id": f"log_{now_utc.strftime('%Y%m%d%H%M%S')}_{uuid.uuid4().hex[:8]}",
            "timestampUtc": now_utc.isoformat().replace("+00:00", "Z"),
            "timestampIst": now_ist.strftime("%Y-%m-%d %H:%M:%S IST"),
            "actorUsername": str(actor_dict.get("username") or "system"),
            "actorName": str(actor_dict.get("name") or actor_dict.get("username") or "System"),
            "actorRole": str(actor_dict.get("role") or "admin"),
            "action": str(action or "").strip(),
            "target": str(target or "").strip(),
            "details": sanitized_details,
        }
        if source:
            entry["source"] = str(source)

        db_client = _get_active_firestore_db()
        if db_client is not None:
            try:
                db_client.collection("erp_audit_logs").document(entry["id"]).set(entry)
            except Exception as e:
                print(f"Warning: Firestore audit log failed: {e}")

        json_line = json.dumps(entry, ensure_ascii=False)
        with file_lock:
            os.makedirs(TMP_DATA_DIR, exist_ok=True)
            os.makedirs(AUDIT_LOGS_TMP_DIR, exist_ok=True)
            for path in (
                os.path.join(TMP_DATA_DIR, "audit_logs.jsonl"),
                os.path.join(AUDIT_LOGS_TMP_DIR, f"{date_str}.jsonl"),
            ):
                with open(path, "a", encoding="utf-8") as f:
                    f.write(json_line + "\n")

        _append_audit_log_to_github(date_str, json_line)
    except Exception as e:
        print(f"Warning: _log_audit_event failed: {e}")


@app.route("/api/health", methods=["GET"])
def health_check():
    admin_password = ADMIN_PASSWORD or os.environ.get("ADMIN_PASSWORD", "").strip()
    gemini_key = _resolve_gemini_api_key()
    return _no_store_json({
        "status": "ok",
        "storage": "firestore" if firestore_db is not None else "tmp_fallback",
        "admin_password_configured": bool(admin_password),
        "firebase_initialized": firebase_app is not None,
        "gemini_api_key_configured": bool(gemini_key),
        "gemini_model": PRIMARY_GEMINI_MODEL,
    })


@app.route("/api/admin/verify", methods=["POST"])
def verify_admin():
    is_authorized, _ = verify_auth_token()
    if not is_authorized:
        return jsonify({"error": "Unauthorized"}), 401
    return jsonify({"ok": True})


# --- API Routes ---

@app.route("/api/seats/check", methods=["GET"])
def check_seats():
    grade = request.args.get("class")
    track = request.args.get("track", "General")

    if not grade:
        return jsonify({"error": "Missing class parameter"}), 400

    if grade not in VALID_CLASSES:
        return jsonify({"error": f"Invalid class name: {grade}"}), 400

    settings = load_settings()
    if not settings.get("admissions_open", True):
        return _no_store_json({
            "available": False,
            "seats_left": 0,
            "admissions_open": False,
            "message": settings.get("admissions_closed_message", DEFAULT_ADMISSIONS_CLOSED_MESSAGE),
        })

    seats = load_seats()
    class_config = seats.get(grade, {"availableSeats": 0, "status": "House Full"})
    standard_available = class_config.get("availableSeats", 0)

    if standard_available <= 0:
        return _no_store_json({"available": False, "seats_left": 0, "admissions_open": True})

    if track == "IIT_FOUNDATION":
        iit_map = settings.get("iit_seats", {})
        class_iit = iit_map.get(grade, {"total": 10, "allocated": 0})
        total_iit = class_iit.get("total", 10)
        allocated_iit = class_iit.get("allocated", 0)
        iit_available = max(0, total_iit - allocated_iit)

        if iit_available <= 0:
            return _no_store_json({"available": False, "seats_left": 0, "admissions_open": True})

        return _no_store_json({
            "available": True,
            "seats_left": min(standard_available, iit_available),
            "admissions_open": True,
        })

    return _no_store_json({"available": True, "seats_left": standard_available, "admissions_open": True})


@app.route("/api/seats", methods=["GET"])
def get_seats():
    seats = load_seats()
    return _no_store_json(seats)


@app.route("/api/admissions", methods=["POST"])
@app.route("/api/submit-admission", methods=["POST"])
def submit_admission():
    data = request.json or {}
    student_name = data.get("studentName")
    guardian_name = data.get("guardianName") or data.get("parentName")
    phone = data.get("phone") or data.get("parentPhone")
    grade = data.get("grade") or data.get("className")
    email = data.get("email", "")
    address = data.get("address", "")
    photo_url = data.get("photoUrl", "")
    birth_date = data.get("birthDate", "")
    birth_cert_url = data.get("birthCertificateUrl", "")
    aadhaar_url = data.get("aadhaarUrl", "")
    tc_url = data.get("transferCertificateUrl", "")
    previous_school = data.get("previousSchool", "")
    stream = data.get("stream", "General")

    if not student_name or not guardian_name or not phone or not grade:
        return jsonify({"error": "Missing required fields"}), 400

    if grade not in VALID_CLASSES:
        return jsonify({"error": f"Invalid class name: {grade}"}), 400

    with file_lock:
        settings = load_settings()
        if not settings.get("admissions_open", True):
            closed_msg = settings.get("admissions_closed_message") or DEFAULT_ADMISSIONS_CLOSED_MESSAGE
            return jsonify({"error": closed_msg}), 403

        # 1. Operational Check Sequence: Verify seat availability first
        seats = load_seats()
        class_config = seats.get(grade, {"availableSeats": 0, "status": "House Full"})
        current_count = class_config.get("availableSeats", 0)

        if current_count <= 0:
            return jsonify({"error": f"Admissions Closed: No seats available in {grade}"}), 400

        # 2. Operational Check Sequence: Verify IIT seat cap if stream is IIT_FOUNDATION
        if stream == "IIT_FOUNDATION":
            iit_map = settings.get("iit_seats", {})
            class_iit = iit_map.get(grade, {"total": 10, "allocated": 0})
            total_iit_seats = class_iit.get("total", 10)
            allocated_iit_seats = class_iit.get("allocated", 0)
            if allocated_iit_seats >= total_iit_seats:
                return jsonify({"error": f"IIT Foundation track seats are full for {grade}"}), 400

        # Decrement seat count
        new_count = current_count - 1
        new_status = class_config.get("status", "Admissions Open")
        if new_count == 0:
            new_status = "House Full"
        elif new_count <= 5:
            new_status = "Seats Filling Fast"

        seats[grade] = {"availableSeats": new_count, "status": new_status}
        save_seats(seats)

        now_utc = datetime.datetime.now(datetime.timezone.utc)
        existing_admissions = load_admissions()
        reference_code = _generate_reference_code(existing_admissions)
        new_record = {
            "id": reference_code,
            "referenceCode": reference_code,
            "studentName": student_name,
            "guardianName": guardian_name,
            "phone": phone,
            "grade": grade,
            "submissionDate": now_utc.isoformat().replace("+00:00", "Z"),
            "photoUrl": photo_url,
            "birthDate": birth_date,
            "email": email,
            "address": address,
            "birthCertificateUrl": birth_cert_url,
            "aadhaarUrl": aadhaar_url,
            "transferCertificateUrl": tc_url,
            "status": "Pending Review",
            "stream": stream,
            "fee": data.get("fee", ""),
            "previousSchool": previous_school,
        }
        add_admission_record(new_record)

    return jsonify({
        "success": True,
        "id": reference_code,
        "referenceCode": reference_code,
        "admission": new_record,
        "message": f"Admission form submitted successfully for {student_name} in {grade}.",
        "seats": seats,
    })


@app.route("/api/admin/update-seats", methods=["POST"])
def update_seats():
    is_authorized, auth_result = verify_auth_token()
    if not is_authorized:
        return jsonify({"error": "Unauthorized"}), 401

    data = request.json or {}
    class_name = data.get("className")
    seats_count = data.get("seats")
    status = data.get("status")

    if not class_name or seats_count is None:
        return jsonify({"error": "Missing class name or seats count"}), 400

    if class_name not in VALID_CLASSES:
        return jsonify({"error": f"Invalid class name: {class_name}"}), 400

    try:
        seats_count = int(seats_count)
        if seats_count < 0:
            raise ValueError
    except ValueError:
        return jsonify({"error": "Seats must be a non-negative integer"}), 400

    seats = load_seats()
    if status is None:
        if seats_count == 0:
            status = "House Full"
        elif seats_count <= 5:
            status = "Seats Filling Fast"
        else:
            status = "Admissions Open"

    seats[class_name] = {"availableSeats": seats_count, "status": status}
    save_seats(seats)
    _log_audit_event(
        "SEAT_COUNT_UPDATE",
        _actor_from_auth_result(auth_result),
        target=class_name,
        details={"availableSeats": seats_count, "status": status},
    )

    return jsonify({
        "success": True,
        "message": f"Updated {class_name} to {seats_count} seats.",
        "seats": seats,
    })


@app.route("/api/admissions", methods=["GET"])
@app.route("/api/admin/admissions", methods=["GET"])
def get_admissions():
    is_authorized, _ = verify_auth_token()
    if not is_authorized:
        return jsonify({"error": "Unauthorized"}), 401

    admissions = load_admissions()
    return _no_store_json(admissions)


@app.route("/api/admin/update-admission-status", methods=["POST"])
def update_admission_status_route():
    is_authorized, auth_result = verify_auth_token()
    if not is_authorized:
        return jsonify({"error": "Unauthorized"}), 401

    data = request.json or {}
    admission_id = data.get("id")
    new_status = data.get("status")

    if not admission_id or not new_status:
        return jsonify({"error": "Missing id or status"}), 400

    result, err = update_admission_status_record(admission_id, new_status)
    if err:
        return jsonify({"error": err}), 400
    if result:
        _log_audit_event(
            "ADMISSION_STATUS_UPDATE",
            _actor_from_auth_result(auth_result),
            target=str(admission_id),
            details={"status": new_status},
        )
        return jsonify({"success": True, "message": f"Updated admission {admission_id} to {new_status}."})
    return jsonify({"error": "Admission record not found"}), 404


@app.route("/api/admin/delete-admission", methods=["POST"])
def delete_admission_route():
    is_authorized, auth_result = verify_auth_token()
    if not is_authorized:
        return jsonify({"error": "Unauthorized"}), 401

    data = request.json or {}
    admission_id = data.get("id")

    if not admission_id:
        return jsonify({"error": "Missing id"}), 400

    if delete_admission_record(admission_id):
        _log_audit_event(
            "ADMISSION_DELETE",
            _actor_from_auth_result(auth_result),
            target=str(admission_id),
        )
        return jsonify({"success": True, "message": f"Deleted admission {admission_id}."})
    return jsonify({"error": "Admission record not found"}), 404


def _resolve_gemini_api_key(settings=None):
    env_key = os.environ.get("GEMINI_API_KEY", "").strip()
    if env_key:
        return env_key
    google_env_key = os.environ.get("GOOGLE_API_KEY", "").strip()
    if google_env_key:
        return google_env_key
    if settings is None:
        settings = load_settings()
    for field in ("GEMINI_API_KEY", "gemini_api_key", "api_key"):
        val = settings.get(field)
        if isinstance(val, str) and val.strip():
            return val.strip()
    return ""


def _build_live_seats_context(settings):
    admissions_open = settings.get("admissions_open", True)
    lines = [
        f"Overall Admissions Status: {'OPEN' if admissions_open else 'CLOSED'}"
    ]
    if not admissions_open:
        closed_msg = settings.get("admissions_closed_message") or DEFAULT_ADMISSIONS_CLOSED_MESSAGE
        lines.append(f"Closed Notice: {closed_msg}")

    seats = load_seats()
    for cls in VALID_CLASSES:
        cls_info = seats.get(cls, {})
        avail = cls_info.get("availableSeats", 0)
        status = cls_info.get("status", "House Full")
        lines.append(f"- {cls}: {avail} seats available ({status})")

    iit_map = settings.get("iit_seats", {})
    if isinstance(iit_map, dict) and iit_map:
        lines.append("IIT Foundation Track Seats:")
        for cls in ("Class 6", "Class 7", "Class 8", "Class 9"):
            cls_iit = iit_map.get(cls, {"total": 10, "allocated": 0})
            total = cls_iit.get("total", 10)
            allocated = cls_iit.get("allocated", 0)
            remaining = max(0, total - allocated)
            lines.append(f"- {cls} IIT Foundation: {remaining} of {total} seats available")

    return "\n".join(lines)


def _sanitize_error_reason(text, api_key=""):
    msg = str(text or "Unknown error").strip().replace("\n", " ")
    if api_key:
        msg = msg.replace(api_key, "[REDACTED]")
    return msg[:180]


def _call_gemini_model(api_key, model_name, system_instruction, user_message):
    if requests is not None:
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{model_name}:generateContent"
        payload = {
            "system_instruction": {
                "parts": [{"text": system_instruction}]
            },
            "contents": [
                {
                    "role": "user",
                    "parts": [{"text": user_message}],
                }
            ],
            "generationConfig": {
                "maxOutputTokens": 400,
                "temperature": 0.4,
            },
        }
        resp = requests.post(
            url,
            headers={
                "Content-Type": "application/json",
                "x-goog-api-key": api_key,
            },
            json=payload,
            timeout=20,
        )
        if resp.status_code != 200:
            err_detail = f"HTTP {resp.status_code}"
            try:
                err_json = resp.json().get("error") or {}
                err_status = err_json.get("status") or ""
                err_msg = err_json.get("message") or ""
                detail_parts = [p for p in (err_status, err_msg) if p]
                if detail_parts:
                    err_detail = f"HTTP {resp.status_code}: {' - '.join(detail_parts)}"
            except Exception:
                pass
            raise RuntimeError(f"{model_name} failed ({err_detail})")

        resp_json = resp.json()
        candidates = resp_json.get("candidates") or []
        if candidates:
            parts = (candidates[0].get("content") or {}).get("parts") or []
            reply_text = "".join(
                p.get("text", "") for p in parts if isinstance(p, dict)
            ).strip()
            if reply_text:
                return reply_text
        raise RuntimeError(f"{model_name} returned an empty response")

    if genai and genai_types:
        client = genai.Client(api_key=api_key)
        response = client.models.generate_content(
            model=model_name,
            contents=user_message,
            config=genai_types.GenerateContentConfig(
                system_instruction=system_instruction,
                max_output_tokens=400,
            ),
        )
        reply_text = (response.text or "").strip()
        if reply_text:
            return reply_text
        raise RuntimeError(f"{model_name} returned an empty response")

    raise RuntimeError("No Gemini HTTP client or SDK installed on server")


@app.route("/api/admin/chat-config", methods=["GET", "POST"])
def chat_config():
    is_authorized, result = verify_auth_token()
    if not is_authorized:
        return jsonify({"error": f"Unauthorized: {result}"}), 401

    if request.method == "GET":
        website_data_content = load_website_data()
        settings = load_settings()
        return jsonify({
            "website_data": website_data_content,
            "api_key": settings.get("GEMINI_API_KEY", ""),
        })

    elif request.method == "POST":
        data = request.json or {}
        new_website_data = data.get("website_data")
        new_api_key = data.get("api_key")

        if new_website_data is not None:
            save_website_data(new_website_data)

        if new_api_key is not None:
            settings = load_settings()
            settings["GEMINI_API_KEY"] = str(new_api_key).strip()
            save_settings(settings)

        _log_audit_event(
            "CHAT_CONFIG_UPDATE",
            _actor_from_auth_result(result),
            target="chat-config",
            details={
                "updatedWebsiteData": new_website_data is not None,
                "updatedApiKey": new_api_key is not None,
            },
        )
        return jsonify({"success": True, "message": "Chatbot configuration updated successfully."})


@app.route("/api/chat", methods=["POST"])
def chat():
    data = request.json or {}
    message = str(data.get("message") or "").strip()

    if not message:
        return jsonify({"error": "Message is required"}), 400

    settings = load_settings()
    api_key = _resolve_gemini_api_key(settings)

    if not api_key:
        return jsonify({
            "error": "Gemini API integration is not configured",
            "reason": "Missing GEMINI_API_KEY",
        }), 503

    website_context = load_website_data()
    live_seats_context = _build_live_seats_context(settings)

    system_instruction = (
        "You are the official AI guide for Vijaya Bharathi High School.\n"
        "Follow these rules strictly:\n"
        "1. For simple greetings, welcomes, and pleasantries (such as 'Hi', 'Hello', 'Hey', 'Good morning', 'Good afternoon', 'How are you', 'Thanks', 'Thank you'), respond warmly, politely, and naturally as the school's helpful AI guide, and briefly invite them to ask about admissions, school timings, facilities, or transport. Never reply to a greeting with 'That information is not available on the website.'\n"
        "2. For factual questions about the school, admissions, or seat availability, answer clearly and accurately using ONLY the provided Official Website Data and Live Admissions & Seat Availability below.\n"
        "3. If the user asks for a specific date, event, fee, or factual detail that is NOT explicitly present in the provided data, do not guess. Instead, reply with: 'That information is not available on the website. Please contact the school office directly at +91 8571 223047 for assistance.'\n\n"
        f"Live Admissions & Seat Availability:\n{live_seats_context}\n\n"
        f"Official Website Data:\n{website_context}"
    )

    last_error = None
    for model_name in (PRIMARY_GEMINI_MODEL, FALLBACK_GEMINI_MODEL):
        try:
            reply_text = _call_gemini_model(api_key, model_name, system_instruction, message)
            return jsonify({"response": reply_text, "model": model_name})
        except Exception as e:
            last_error = _sanitize_error_reason(e, api_key)
            print(f"Gemini API Error ({model_name}): {last_error}")

    return jsonify({
        "error": "Failed to communicate with Gemini API",
        "reason": last_error or "Unknown Gemini API error",
    }), 502


@app.route("/api/admin/download-admissions", methods=["GET"])
def download_admissions():
    is_authorized, _ = verify_auth_token()
    if not is_authorized:
        return jsonify({"error": "Unauthorized"}), 401

    if not docx:
        return jsonify({"error": "python-docx is not installed on the server."}), 503

    admissions = load_admissions()
    if not admissions:
        return jsonify({"error": "No admissions registered yet. Please submit an admission form first."}), 404

    doc = docx.Document()
    doc.add_heading("Vijaya Bharathi School - Admissions 2026", 0)

    table = doc.add_table(rows=1, cols=8)
    hdr_cells = table.rows[0].cells
    headers = [
        "Reference Code",
        "Date/Time",
        "Student Name",
        "Parent Name",
        "Phone Number",
        "Class Applied",
        "Email",
        "Address",
    ]
    for idx, title in enumerate(headers):
        hdr_cells[idx].text = title
        for paragraph in hdr_cells[idx].paragraphs:
            for run in paragraph.runs:
                run.font.bold = True

    for adm in admissions:
        row_cells = table.add_row().cells
        ref_code = str(adm.get("referenceCode") or adm.get("id") or "")
        row_cells[0].text = ref_code
        row_cells[1].text = str(adm.get("submissionDate", ""))
        row_cells[2].text = str(adm.get("studentName", ""))
        row_cells[3].text = str(adm.get("guardianName") or adm.get("parentName") or "")
        row_cells[4].text = str(adm.get("phone") or adm.get("parentPhone") or "")
        row_cells[5].text = str(adm.get("grade") or adm.get("className") or "")
        row_cells[6].text = str(adm.get("email", ""))
        row_cells[7].text = str(adm.get("address", ""))

    doc_buffer = io.BytesIO()
    doc.save(doc_buffer)
    doc_buffer.seek(0)

    return send_file(
        doc_buffer,
        as_attachment=True,
        download_name="Admissions_2026.docx",
        mimetype="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    )


@app.route("/api/contact", methods=["POST"])
def submit_contact():
    data = request.json or {}
    name = data.get("name")
    phone = data.get("phone")
    subject = data.get("subject", "")
    message = data.get("message")
    email = data.get("email", "")

    if not name or not phone or not message:
        return jsonify({"error": "Missing required fields"}), 400

    now_utc = datetime.datetime.now(datetime.timezone.utc)
    new_message = {
        "id": f"msg_{int(now_utc.timestamp() * 1000)}",
        "name": name,
        "email": email,
        "phone": phone,
        "subject": subject,
        "message": message,
        "timestamp": now_utc.isoformat().replace("+00:00", "Z"),
    }
    add_contact_message_record(new_message)

    return jsonify({"success": True, "message": "Message sent successfully."})


@app.route("/api/admin/messages", methods=["GET"])
def get_contact_messages():
    is_authorized, result = verify_auth_token()
    if not is_authorized:
        return jsonify({"error": f"Unauthorized: {result}"}), 401
    messages = load_contact_messages()
    messages.sort(key=lambda x: x.get("timestamp", ""), reverse=True)
    return jsonify(messages)


@app.route("/api/admin/delete-message", methods=["POST"])
def delete_contact_message_route():
    is_authorized, result = verify_auth_token()
    if not is_authorized:
        return jsonify({"error": f"Unauthorized: {result}"}), 401

    data = request.json or {}
    message_id = data.get("id")

    if not message_id:
        return jsonify({"error": "Missing message id"}), 400

    if delete_contact_message_record(message_id):
        _log_audit_event(
            "MESSAGE_DELETE",
            _actor_from_auth_result(result),
            target=str(message_id),
        )
        return jsonify({"success": True, "message": f"Deleted message {message_id}."})
    return jsonify({"error": "Message not found"}), 404


@app.route("/api/site-config", methods=["GET"])
def public_site_config():
    settings = load_settings()
    phone = _resolve_school_phone()
    return _no_store_json({
        "schoolPhone": phone,
        "phone": phone,
        "approvePublicGalleryPosts": settings.get("approvePublicGalleryPosts", True),
        "admissions_open": settings.get("admissions_open", True),
        "admissions_closed_message": settings.get(
            "admissions_closed_message", DEFAULT_ADMISSIONS_CLOSED_MESSAGE
        ),
    })


@app.route("/api/settings", methods=["GET", "PUT"])
def public_settings():
    if request.method == "GET":
        settings = load_settings()
        return _no_store_json({
            "schoolPhone": _resolve_school_phone(),
            "approvePublicGalleryPosts": settings.get("approvePublicGalleryPosts", True),
            "admissions_open": settings.get("admissions_open", True),
            "admissions_closed_message": settings.get(
                "admissions_closed_message", DEFAULT_ADMISSIONS_CLOSED_MESSAGE
            ),
        })

    is_authorized, auth_result = verify_auth_token()
    if not is_authorized:
        return jsonify({"error": "Unauthorized"}), 401

    data = request.json or {}
    with file_lock:
        settings = load_settings()
        if "approvePublicGalleryPosts" in data:
            settings["approvePublicGalleryPosts"] = bool(data["approvePublicGalleryPosts"])
        if "admissions_open" in data:
            settings["admissions_open"] = bool(data["admissions_open"])
        if "admissions_closed_message" in data:
            msg = str(data.get("admissions_closed_message") or "").strip()
            settings["admissions_closed_message"] = msg or DEFAULT_ADMISSIONS_CLOSED_MESSAGE
        save_settings(settings)

    _log_audit_event(
        "APP_SETTINGS_UPDATE",
        _actor_from_auth_result(auth_result),
        target="settings",
        details={
            "approvePublicGalleryPosts": settings.get("approvePublicGalleryPosts", True),
            "admissions_open": settings.get("admissions_open", True),
        },
    )
    return _no_store_json({
        "success": True,
        "schoolPhone": _resolve_school_phone(),
        "approvePublicGalleryPosts": settings.get("approvePublicGalleryPosts", True),
        "admissions_open": settings.get("admissions_open", True),
        "admissions_closed_message": settings.get(
            "admissions_closed_message", DEFAULT_ADMISSIONS_CLOSED_MESSAGE
        ),
    })


@app.route("/api/admin/settings", methods=["GET", "POST", "PUT"])
def admin_settings():
    is_authorized, result = verify_auth_token()
    if not is_authorized:
        return jsonify({"error": f"Unauthorized: {result}"}), 401

    if request.method == "GET":
        settings = load_settings()
        return _no_store_json({
            "approvePublicGalleryPosts": settings.get("approvePublicGalleryPosts", True),
            "admissions_open": settings.get("admissions_open", True),
            "admissions_closed_message": settings.get(
                "admissions_closed_message", DEFAULT_ADMISSIONS_CLOSED_MESSAGE
            ),
        })

    data = request.json or {}
    with file_lock:
        settings = load_settings()
        if "approvePublicGalleryPosts" in data:
            settings["approvePublicGalleryPosts"] = bool(data["approvePublicGalleryPosts"])
        if "admissions_open" in data:
            settings["admissions_open"] = bool(data["admissions_open"])
        if "admissions_closed_message" in data:
            msg = str(data.get("admissions_closed_message") or "").strip()
            settings["admissions_closed_message"] = msg or DEFAULT_ADMISSIONS_CLOSED_MESSAGE
        save_settings(settings)

    _log_audit_event(
        "APP_SETTINGS_UPDATE",
        _actor_from_auth_result(result),
        target="admin/settings",
        details={
            "approvePublicGalleryPosts": settings.get("approvePublicGalleryPosts", True),
            "admissions_open": settings.get("admissions_open", True),
        },
    )
    return _no_store_json({
        "success": True,
        "message": "App settings updated successfully.",
        "schoolPhone": _resolve_school_phone(),
        "approvePublicGalleryPosts": settings.get("approvePublicGalleryPosts", True),
        "admissions_open": settings.get("admissions_open", True),
        "admissions_closed_message": settings.get(
            "admissions_closed_message", DEFAULT_ADMISSIONS_CLOSED_MESSAGE
        ),
    })


@app.route("/api/settings/iit-seats", methods=["GET", "PUT"])
def iit_seats_settings():
    if request.method == "GET":
        settings = load_settings()
        return _no_store_json(settings.get("iit_seats", DEFAULT_IIT_SEATS))

    elif request.method == "PUT":
        is_authorized, auth_result = verify_auth_token()
        if not is_authorized:
            return jsonify({"error": "Unauthorized"}), 401

        data = request.json or {}
        class_name = data.get("className")
        if not class_name:
            return jsonify({"error": "Missing className"}), 400

        with file_lock:
            settings = load_settings()
            iit_map = settings.setdefault("iit_seats", {})
            class_iit = iit_map.setdefault(class_name, {"total": 10, "allocated": 0})

            if "total" in data:
                try:
                    class_iit["total"] = int(data["total"])
                except (ValueError, TypeError):
                    return jsonify({"error": "Invalid total value"}), 400

            if "allocated" in data:
                try:
                    class_iit["allocated"] = int(data["allocated"])
                except (ValueError, TypeError):
                    return jsonify({"error": "Invalid allocated value"}), 400

            save_settings(settings)
            _log_audit_event(
                "IIT_SEAT_COUNT_UPDATE",
                _actor_from_auth_result(auth_result),
                target=str(class_name),
                details={"total": class_iit["total"], "allocated": class_iit["allocated"]},
            )
            return jsonify({
                "success": True,
                "className": class_name,
                "total": class_iit["total"],
                "allocated": class_iit["allocated"],
            })


def _normalize_gallery_memory(raw_memory):
    item = dict(raw_memory or {})
    mem_id = str(item.get("id") or "")
    name = str(item.get("name") or item.get("fullName") or item.get("authorName") or "").strip()
    relationship = str(
        item.get("relationship")
        or item.get("relationshipOrBatch")
        or item.get("role")
        or item.get("relation")
        or item.get("batch")
        or ""
    ).strip()
    text = str(
        item.get("text")
        or item.get("memoryProse")
        or item.get("caption")
        or item.get("message")
        or ""
    ).strip()
    title = str(item.get("title") or "").strip()
    image = str(item.get("image") or item.get("photoUrl") or item.get("imageUrl") or "").strip()
    status = str(item.get("status") or "pending").strip().lower()
    created_at = str(item.get("submissionDate") or item.get("createdAt") or "").strip()

    normalized = dict(item)
    normalized.update({
        "id": mem_id,
        "name": name,
        "fullName": name,
        "authorName": name,
        "relationship": relationship,
        "relationshipOrBatch": relationship,
        "role": relationship,
        "text": text,
        "memoryProse": text,
        "caption": text,
        "image": image,
        "photoUrl": image,
        "imageUrl": image,
        "status": status,
        "submissionDate": created_at,
        "createdAt": created_at,
    })
    if title:
        normalized["title"] = title
    return normalized


def _memory_sort_key(memory):
    ts = str(memory.get("submissionDate") or memory.get("createdAt") or "").strip()
    if ts:
        return (1, ts, str(memory.get("id") or ""))
    return (0, "", str(memory.get("id") or ""))


def _handle_update_memory_status(memory_id, raw_status, actor=None):
    new_status = str(raw_status or "").strip().lower()
    if new_status not in ("pending", "approved", "declined", "rejected"):
        return _no_store_json(
            {"error": "Status must be one of: pending, approved, declined, rejected"},
            400,
        )

    if update_gallery_memory_status_record(memory_id, new_status):
        _log_audit_event(
            "GALLERY_STATUS_UPDATE",
            actor,
            target=str(memory_id),
            details={"status": new_status},
        )
        return _no_store_json({
            "success": True,
            "id": memory_id,
            "status": new_status,
            "message": f"Memory {memory_id} updated to {new_status}.",
        })
    return _no_store_json({"error": "Memory not found"}, 404)


def _handle_delete_memory(memory_id, actor=None):
    if delete_gallery_memory_record(memory_id):
        _log_audit_event(
            "GALLERY_DELETE",
            actor,
            target=str(memory_id),
        )
        return _no_store_json({
            "success": True,
            "id": memory_id,
            "message": f"Memory {memory_id} deleted.",
        })
    return _no_store_json({"error": "Memory not found"}, 404)


@app.route("/api/submit-memory", methods=["POST"])
def submit_memory_legacy():
    return post_memory()


@app.route("/api/memories", methods=["POST"])
def post_memory():
    try:
        data = request.json or {}
        name = (data.get("name") or data.get("fullName") or data.get("authorName") or "").strip()
        text = (
            data.get("text")
            or data.get("memoryProse")
            or data.get("caption")
            or data.get("message")
            or ""
        ).strip()

        if not name or not text:
            return jsonify({"error": "Name/fullName and text/memoryProse are required"}), 400

        relationship = (
            data.get("relationship")
            or data.get("relationshipOrBatch")
            or data.get("role")
            or data.get("relation")
            or data.get("batch")
            or ""
        ).strip()
        image = (data.get("image") or data.get("photoUrl") or data.get("imageUrl") or "").strip()
        now_local = datetime.datetime.now()
        now_iso = now_local.isoformat()
        new_memory = {
            "id": data.get("id") or f"mem_{int(now_local.timestamp() * 1000)}",
            "name": name,
            "fullName": name,
            "relationship": relationship,
            "relationshipOrBatch": relationship,
            "text": text,
            "memoryProse": text,
            "image": image,
            "photoUrl": image,
            "status": str(data.get("status") or "pending").strip().lower(),
            "submissionDate": now_iso,
            "createdAt": now_iso,
        }
        title = str(data.get("title") or "").strip()
        if title:
            new_memory["title"] = title
        add_gallery_memory_record(new_memory)

        return jsonify({"success": True, "message": "Memory submitted successfully.", "memory": new_memory})
    except Exception as e:
        return jsonify({"error": str(e)}), 500


@app.route("/api/memories", methods=["GET"])
@app.route("/api/admin/gallery-memories", methods=["GET"])
def get_all_memories():
    is_authorized, result = verify_auth_token()
    if not is_authorized:
        return _no_store_json({"error": f"Unauthorized: {result}"}, 401)

    try:
        memories = [_normalize_gallery_memory(m) for m in load_gallery_memories()]
        memories.sort(key=_memory_sort_key, reverse=True)
        return _no_store_json(memories)
    except Exception as e:
        return _no_store_json({"error": str(e)}, 500)


@app.route("/api/memories/pending", methods=["GET"])
def get_pending_memories():
    is_authorized, result = verify_auth_token()
    if not is_authorized:
        return _no_store_json({"error": f"Unauthorized: {result}"}, 401)

    try:
        memories = [_normalize_gallery_memory(m) for m in load_gallery_memories()]
        pending = [m for m in memories if m.get("status", "").lower() == "pending"]
        pending.sort(key=_memory_sort_key, reverse=True)
        return _no_store_json(pending)
    except Exception as e:
        return _no_store_json({"error": str(e)}, 500)


@app.route("/api/memories/approved", methods=["GET"])
def get_approved_memories():
    try:
        memories = [_normalize_gallery_memory(m) for m in load_gallery_memories()]
        approved = [m for m in memories if m.get("status", "").lower() == "approved"]
        approved.sort(key=_memory_sort_key, reverse=True)
        return _no_store_json(approved)
    except Exception as e:
        return _no_store_json({"error": str(e)}, 500)


@app.route("/api/memories/<string:memory_id>", methods=["PUT"])
def update_memory_status(memory_id):
    is_authorized, result = verify_auth_token()
    if not is_authorized:
        return _no_store_json({"error": f"Unauthorized: {result}"}, 401)

    try:
        data = request.json or {}
        if not data.get("status"):
            return _no_store_json({"error": "Status is required"}, 400)
        return _handle_update_memory_status(memory_id, data.get("status"), _actor_from_auth_result(result))
    except Exception as e:
        return _no_store_json({"error": str(e)}, 500)


@app.route("/api/admin/gallery-memories/status", methods=["POST"])
def admin_update_gallery_memory_status():
    is_authorized, result = verify_auth_token()
    if not is_authorized:
        return _no_store_json({"error": f"Unauthorized: {result}"}, 401)

    try:
        data = request.json or {}
        memory_id = str(data.get("id") or "").strip()
        if not memory_id or not data.get("status"):
            return _no_store_json({"error": "Both id and status are required"}, 400)
        return _handle_update_memory_status(memory_id, data.get("status"), _actor_from_auth_result(result))
    except Exception as e:
        return _no_store_json({"error": str(e)}, 500)


@app.route("/api/memories/<string:memory_id>", methods=["DELETE"])
@app.route("/api/admin/gallery-memories/<string:memory_id>", methods=["DELETE"])
def delete_memory(memory_id):
    is_authorized, result = verify_auth_token()
    if not is_authorized:
        return _no_store_json({"error": f"Unauthorized: {result}"}, 401)

    try:
        return _handle_delete_memory(memory_id, _actor_from_auth_result(result))
    except Exception as e:
        return _no_store_json({"error": str(e)}, 500)


@app.route("/api/admin/gallery-memories/delete", methods=["POST"])
def admin_delete_gallery_memory():
    is_authorized, result = verify_auth_token()
    if not is_authorized:
        return _no_store_json({"error": f"Unauthorized: {result}"}, 401)

    try:
        data = request.json or {}
        memory_id = str(data.get("id") or "").strip()
        if not memory_id:
            return _no_store_json({"error": "Memory id is required"}, 400)
        return _handle_delete_memory(memory_id, _actor_from_auth_result(result))
    except Exception as e:
        return _no_store_json({"error": str(e)}, 500)


def _verify_notice_staff_auth():
    is_authorized, auth_result = verify_auth_token()
    if is_authorized:
        return True, _actor_from_auth_result(auth_result)
    erp_user = verify_erp_token()
    if erp_user and erp_user.get("role") in ("principal", "teacher"):
        return True, erp_user
    return False, None


@app.route("/api/notices", methods=["GET", "POST"])
def notices_collection():
    if request.method == "GET":
        notices = load_notices()
        return _no_store_json(notices)

    ok, actor = _verify_notice_staff_auth()
    if not ok:
        if getattr(g, "_erp_deactivated", False):
            return _no_store_json(
                {
                    "error": "Your teacher account has been deactivated by the Principal.",
                    "code": "ACCOUNT_DEACTIVATED",
                },
                status=403,
            )
        return jsonify({"error": "Unauthorized"}), 401

    data = request.json or {}
    title = str(data.get("title") or "").strip()
    description = str(
        data.get("description") or data.get("message") or data.get("content") or ""
    ).strip()
    category = str(data.get("category") or "CIRCULAR").strip() or "CIRCULAR"

    if not title or not description:
        return jsonify({"error": "Title and description are required"}), 400

    now_utc = datetime.datetime.now(datetime.timezone.utc)
    ist_now = datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=5, minutes=30)))
    date_val = str(data.get("date") or "").strip() or ist_now.strftime("%Y-%m-%d")

    new_notice = {
        "id": f"not_{uuid.uuid4().hex[:8]}",
        "category": category,
        "title": title,
        "description": description,
        "content": description,
        "date": date_val,
        "createdAt": now_utc.isoformat().replace("+00:00", "Z"),
    }
    saved = add_notice_record(new_notice)
    _log_audit_event(
        "NOTICE_CREATE",
        actor,
        target=str((saved or {}).get("id") or new_notice["id"]),
        details={"category": category, "title": title, "date": date_val},
    )
    return _no_store_json({"success": True, "notice": saved}, 201)


@app.route("/api/notices/<string:notice_id>", methods=["PUT", "DELETE"])
def notice_item(notice_id):
    ok, actor = _verify_notice_staff_auth()
    if not ok:
        if getattr(g, "_erp_deactivated", False):
            return _no_store_json(
                {
                    "error": "Your teacher account has been deactivated by the Principal.",
                    "code": "ACCOUNT_DEACTIVATED",
                },
                status=403,
            )
        return jsonify({"error": "Unauthorized"}), 401

    if request.method == "PUT":
        data = request.json or {}
        updates = {}
        if "category" in data:
            updates["category"] = str(data.get("category") or "CIRCULAR").strip() or "CIRCULAR"
        if "title" in data:
            title = str(data.get("title") or "").strip()
            if not title:
                return jsonify({"error": "Title cannot be empty"}), 400
            updates["title"] = title
        if any(k in data for k in ("description", "message", "content")):
            desc = str(
                data.get("description") or data.get("message") or data.get("content") or ""
            ).strip()
            if not desc:
                return jsonify({"error": "Description cannot be empty"}), 400
            updates["description"] = desc
            updates["content"] = desc
        if "date" in data and str(data.get("date") or "").strip():
            updates["date"] = str(data["date"]).strip()

        updated = update_notice_record(notice_id, updates)
        if not updated:
            return jsonify({"error": "Notice not found"}), 404
        _log_audit_event(
            "NOTICE_UPDATE",
            actor,
            target=str(notice_id),
            details=updates,
        )
        return _no_store_json({"success": True, "notice": updated})

    if delete_notice_record(notice_id):
        _log_audit_event("NOTICE_DELETE", actor, target=str(notice_id))
        return _no_store_json({"success": True, "message": f"Deleted notice {notice_id}."})
    return jsonify({"error": "Notice not found"}), 404


# --- ERP Phase 1: Collections (erp_users, erp_students), Auth & Routes ---

ERP_USERS_TMP_FILE = os.path.join(TMP_DATA_DIR, "erp_users.json")
ERP_TEACHERS_TMP_FILE = os.path.join(TMP_DATA_DIR, "erp_teachers.json")
ERP_STUDENTS_TMP_FILE = os.path.join(TMP_DATA_DIR, "erp_students.json")
ERP_ATTENDANCE_TMP_FILE = os.path.join(TMP_DATA_DIR, "erp_attendance.json")
ERP_FEES_TMP_FILE = os.path.join(TMP_DATA_DIR, "erp_fees.json")
ERP_EXAMS_TMP_FILE = os.path.join(TMP_DATA_DIR, "erp_exams.json")
ERP_DRAFTS_TMP_FILE = os.path.join(TMP_DATA_DIR, "erp_drafts.json")
ERP_GRADE_ORDER = {grade: idx for idx, grade in enumerate(VALID_CLASSES)}
ERP_CLASS_ALIASES = {grade.lower(): grade for grade in VALID_CLASSES}
for _idx in range(1, 11):
    _suffix = "st" if _idx == 1 else ("nd" if _idx == 2 else ("rd" if _idx == 3 else "th"))
    ERP_CLASS_ALIASES[str(_idx)] = f"Class {_idx}"
    ERP_CLASS_ALIASES[f"{_idx}{_suffix}"] = f"Class {_idx}"
    ERP_CLASS_ALIASES[f"class{_idx}"] = f"Class {_idx}"
    ERP_CLASS_ALIASES[f"class {_idx}{_suffix}"] = f"Class {_idx}"
    ERP_CLASS_ALIASES[f"class{_idx}{_suffix}"] = f"Class {_idx}"
    ERP_CLASS_ALIASES[f"{_idx}{_suffix} class"] = f"Class {_idx}"
    ERP_CLASS_ALIASES[f"grade {_idx}"] = f"Class {_idx}"
    ERP_CLASS_ALIASES[f"grade{_idx}"] = f"Class {_idx}"
    ERP_CLASS_ALIASES[f"grade {_idx}{_suffix}"] = f"Class {_idx}"


_ROMAN_CLASS_MAP = {
    "i": 1, "ii": 2, "iii": 3, "iv": 4, "v": 5,
    "vi": 6, "vii": 7, "viii": 8, "ix": 9, "x": 10,
}
for _rom, _num in _ROMAN_CLASS_MAP.items():
    ERP_CLASS_ALIASES[_rom] = f"Class {_num}"
    ERP_CLASS_ALIASES[f"class {_rom}"] = f"Class {_num}"
    ERP_CLASS_ALIASES[f"class{_rom}"] = f"Class {_num}"
    ERP_CLASS_ALIASES[f"grade {_rom}"] = f"Class {_num}"
    ERP_CLASS_ALIASES[f"grade{_rom}"] = f"Class {_num}"


def _normalize_dob(dob_str):
    val = str(dob_str or "").strip()
    if not val:
        return ""
    if "T" in val and re.match(r"^\d{4}-\d{2}-\d{2}T", val):
        val = val.split("T", 1)[0].strip()
    for fmt in ("%Y-%m-%d", "%d/%m/%Y", "%m/%d/%Y", "%d-%m-%Y", "%m-%d-%Y", "%Y/%m/%d"):
        try:
            return datetime.datetime.strptime(val, fmt).strftime("%Y-%m-%d")
        except ValueError:
            continue
    return ""


def _normalize_adm(val):
    return re.sub(r"[_\s]+", "-", str(val or "").strip().upper())


def _normalize_admission_no_token(raw_adm):
    return re.sub(r"[-_\s]+", "", str(raw_adm or "").strip().upper())


def _find_student_by_admission_no(students, raw_adm):
    exact_adm = str(raw_adm or "").strip().upper()
    dashed_adm = _normalize_adm(raw_adm)
    norm_token = _normalize_admission_no_token(raw_adm)
    if not norm_token:
        return None
    exact_match = next(
        (s for s in students if str(s.get("admissionNo") or "").strip().upper() == exact_adm),
        None,
    )
    if exact_match:
        return exact_match
    dashed_match = next(
        (s for s in students if _normalize_adm(s.get("admissionNo")) == dashed_adm),
        None,
    )
    if dashed_match:
        return dashed_match
    return next(
        (s for s in students if _normalize_admission_no_token(s.get("admissionNo")) == norm_token),
        None,
    )


def _normalize_erp_grade(raw_grade):
    cleaned = str(raw_grade or "").strip()
    if not cleaned:
        return ""
    return ERP_CLASS_ALIASES.get(cleaned.lower(), cleaned if cleaned in VALID_CLASSES else "")


def _normalize_erp_section(raw_section):
    cleaned = re.sub(r"^SECTION\s*", "", str(raw_section or "").strip().upper())
    sec = re.sub(r"[^A-Z]", "", cleaned)
    if sec and sec[0] in ("A", "B", "C", "D"):
        return sec[0]
    return sec[0] if sec else "A"


IIT_ELIGIBLE_GRADES = ("Class 6", "Class 7", "Class 8", "Class 9")


def is_iit_eligible(grade, section):
    norm_grade = _normalize_erp_grade(grade) or str(grade or "").strip()
    norm_section = _normalize_erp_section(section)
    return (norm_grade in IIT_ELIGIBLE_GRADES) and (norm_section == "D")


def _normalize_student_record(stu):
    if not isinstance(stu, dict):
        return stu
    out = dict(stu)
    out["stream"] = "IIT" if is_iit_eligible(out.get("grade"), out.get("section")) else ""
    return out


def _safe_student_doc_id(admission_no):
    cleaned = str(admission_no or "").strip().upper().replace("/", "-")
    sanitized = re.sub(r"[^A-Za-z0-9_.-]+", "_", cleaned).strip("_-")
    return sanitized or uuid.uuid4().hex


def _hash_erp_password(password, salt=None):
    salt_val = salt or uuid.uuid4().hex[:16]
    digest = hashlib.sha256(f"{salt_val}:{password}".encode("utf-8")).hexdigest()
    return f"{salt_val}${digest}"


def _verify_erp_password(password, stored_hash):
    if not stored_hash or "$" not in stored_hash:
        return False
    salt_val, expected_digest = stored_hash.split("$", 1)
    actual_digest = hashlib.sha256(f"{salt_val}:{password}".encode("utf-8")).hexdigest()
    return hmac.compare_digest(actual_digest, expected_digest)


def _read_erp_tmp_json(filepath, default_value):
    if os.path.exists(filepath):
        try:
            with open(filepath, "r", encoding="utf-8") as f:
                data = json.load(f)
                return data if isinstance(data, list) else default_value
        except Exception:
            return default_value
    return default_value


def _write_erp_tmp_json(filepath, records):
    os.makedirs(os.path.dirname(filepath), exist_ok=True)
    with open(filepath, "w", encoding="utf-8") as f:
        json.dump(records, f, indent=2)


def _safe_erp_doc_id(raw_id):
    cleaned = re.sub(r"[^A-Za-z0-9_.-]+", "_", str(raw_id or "").strip())
    return cleaned.strip("_") or uuid.uuid4().hex


def _get_active_firestore_db(force_refresh=False):
    global firestore_db
    if firestore_db is not None and not force_refresh:
        return firestore_db
    if firebase_app is not None:
        try:
            if (
                os.environ.get("FIREBASE_SERVICE_ACCOUNT_JSON")
                or os.environ.get("GOOGLE_APPLICATION_CREDENTIALS")
                or firebase_app.project_id
            ):
                firestore_db = firestore.client(app=firebase_app)
                return firestore_db
        except Exception as e:
            print(f"Warning: Firestore client init failed: {e}")
    return None


def _load_erp_collection(collection_name, tmp_filepath):
    with file_lock:
        db_client = _get_active_firestore_db()
        if db_client is not None:
            last_err = None
            for attempt in range(2):
                try:
                    client = db_client if attempt == 0 else _get_active_firestore_db(force_refresh=True)
                    items = []
                    for doc_snap in client.collection(collection_name).stream():
                        item = doc_snap.to_dict() or {}
                        item.setdefault("id", doc_snap.id)
                        items.append(item)
                    return items
                except Exception as e:
                    last_err = e
                    print(f"Warning: Firestore load {collection_name} attempt {attempt + 1} failed: {e}")
            raise RuntimeError(f"Failed to load {collection_name} from Cloud Firestore: {last_err}")
        return _read_erp_tmp_json(tmp_filepath, [])


def _save_erp_doc(collection_name, tmp_filepath, doc_id, record):
    safe_id = _safe_erp_doc_id(doc_id)
    payload = dict(record)
    payload["id"] = safe_id
    with file_lock:
        db_client = _get_active_firestore_db()
        if db_client is not None:
            last_err = None
            for attempt in range(2):
                try:
                    client = db_client if attempt == 0 else _get_active_firestore_db(force_refresh=True)
                    client.collection(collection_name).document(safe_id).set(payload)
                    return payload
                except Exception as e:
                    last_err = e
                    print(f"Warning: Firestore save {collection_name}/{safe_id} attempt {attempt + 1} failed: {e}")
            raise RuntimeError(f"Failed to save {collection_name}/{safe_id} to Cloud Firestore: {last_err}")

        records = _read_erp_tmp_json(tmp_filepath, [])
        if collection_name in ("erp_users", "erp_teachers"):
            key_field = "username"
        elif collection_name == "erp_students":
            key_field = "admissionNo"
        else:
            key_field = "id"
        idx = next(
            (
                i for i, item in enumerate(records)
                if item.get("id") == safe_id
                or item.get("id") == doc_id
                or item.get(key_field) == doc_id
            ),
            None,
        )
        if idx is not None:
            records[idx] = payload
        else:
            records.append(payload)
        _write_erp_tmp_json(tmp_filepath, records)
        return payload


def _delete_erp_doc(collection_name, tmp_filepath, doc_id):
    safe_id = _safe_erp_doc_id(doc_id)
    with file_lock:
        db_client = _get_active_firestore_db()
        if db_client is not None:
            last_err = None
            for attempt in range(2):
                try:
                    client = db_client if attempt == 0 else _get_active_firestore_db(force_refresh=True)
                    col_ref = client.collection(collection_name)
                    deleted = False
                    for candidate_id in (safe_id, str(doc_id or "").strip()):
                        if not candidate_id or "/" in candidate_id:
                            continue
                        doc_ref = col_ref.document(candidate_id)
                        if doc_ref.get().exists:
                            doc_ref.delete()
                            deleted = True
                    return deleted
                except Exception as e:
                    last_err = e
                    print(f"Warning: Firestore delete {collection_name}/{safe_id} attempt {attempt + 1} failed: {e}")
            raise RuntimeError(f"Failed to delete {collection_name}/{safe_id} from Cloud Firestore: {last_err}")

        records = _read_erp_tmp_json(tmp_filepath, [])
        remaining = [
            r for r in records
            if r.get("id") not in (safe_id, doc_id)
            and r.get("admissionNo") != doc_id
            and r.get("username") != doc_id
        ]
        if len(remaining) < len(records):
            _write_erp_tmp_json(tmp_filepath, remaining)
            return True
        return False


def _batch_save_erp_docs(collection_name, tmp_filepath, records_by_id):
    if not records_by_id:
        return
    normalized_map = {}
    for doc_id, rec in records_by_id.items():
        safe_id = _safe_erp_doc_id(doc_id)
        item = dict(rec)
        item["id"] = safe_id
        normalized_map[safe_id] = item

    with file_lock:
        db_client = _get_active_firestore_db()
        if db_client is not None:
            last_err = None
            for attempt in range(2):
                try:
                    client = db_client if attempt == 0 else _get_active_firestore_db(force_refresh=True)
                    col_ref = client.collection(collection_name)
                    items = list(normalized_map.items())
                    for i in range(0, len(items), 400):
                        batch = client.batch()
                        for safe_id, rec in items[i : i + 400]:
                            batch.set(col_ref.document(safe_id), rec)
                        batch.commit()
                    return
                except Exception as e:
                    last_err = e
                    print(f"Warning: Firestore batch save {collection_name} attempt {attempt + 1} failed: {e}")
            raise RuntimeError(f"Failed to batch save {collection_name} to Cloud Firestore: {last_err}")

        existing = _read_erp_tmp_json(tmp_filepath, [])
        merged = {
            _safe_erp_doc_id(item.get("id") or item.get("admissionNo") or item.get("username")): item
            for item in existing
        }
        merged.update(normalized_map)
        _write_erp_tmp_json(tmp_filepath, list(merged.values()))


def _batch_delete_erp_docs(collection_name, tmp_filepath, doc_ids):
    """Batch-delete Firestore documents in chunks of 400 (or remove from tmp JSON fallback)."""
    clean_ids = []
    seen = set()
    for did in (doc_ids or []):
        raw_s = str(did or "").strip()
        if not raw_s or "/" in raw_s:
            continue
        safe_id = _safe_erp_doc_id(raw_s)
        for cand in (safe_id, raw_s):
            if cand and "/" not in cand and cand not in seen:
                seen.add(cand)
                clean_ids.append(cand)
    if not clean_ids:
        return 0

    with file_lock:
        db_client = _get_active_firestore_db()
        if db_client is not None:
            last_err = None
            for attempt in range(2):
                try:
                    client = db_client if attempt == 0 else _get_active_firestore_db(force_refresh=True)
                    col_ref = client.collection(collection_name)
                    for i in range(0, len(clean_ids), 400):
                        batch = client.batch()
                        for cid in clean_ids[i : i + 400]:
                            batch.delete(col_ref.document(cid))
                        batch.commit()
                    return len(clean_ids)
                except Exception as e:
                    last_err = e
                    print(f"Warning: Firestore batch delete {collection_name} attempt {attempt + 1} failed: {e}")
            raise RuntimeError(f"Failed to batch delete {collection_name} from Cloud Firestore: {last_err}")

        existing = _read_erp_tmp_json(tmp_filepath, [])
        id_set = set(clean_ids)
        remaining = [
            item for item in existing
            if _safe_erp_doc_id(item.get("id") or item.get("admissionNo") or item.get("username")) not in id_set
            and str(item.get("id") or "") not in id_set
            and str(item.get("admissionNo") or "") not in id_set
            and str(item.get("username") or "") not in id_set
        ]
        deleted_cnt = len(existing) - len(remaining)
        if deleted_cnt > 0:
            _write_erp_tmp_json(tmp_filepath, remaining)
        return deleted_cnt


_erp_seeded_done = False


def _ensure_erp_seeded():
    global _erp_seeded_done
    _erp_seeded_done = True


def _sort_erp_students(students):
    def _sort_key(stu):
        grade_rank = ERP_GRADE_ORDER.get(stu.get("grade", ""), 999)
        section = str(stu.get("section") or "A")
        raw_roll = str(stu.get("rollNo") or "").strip()
        roll_tuple = (0, int(raw_roll)) if raw_roll.isdigit() else (1, raw_roll)
        return (grade_rank, section, roll_tuple, str(stu.get("studentName") or "").lower())

    return sorted(students, key=_sort_key)


def _next_admission_no(existing_students):
    max_num = 2600
    for stu in existing_students:
        adm = str(stu.get("admissionNo") or "")
        match = re.match(r"^VBHS-(\d+)$", adm.strip().upper())
        if match:
            max_num = max(max_num, int(match.group(1)))
    return f"VBHS-{max_num + 1}"


def _next_roll_no(existing_students, grade, section):
    max_roll = 0
    for stu in existing_students:
        if stu.get("grade") == grade and str(stu.get("section") or "A").upper() == section:
            raw_roll = str(stu.get("rollNo") or "").strip()
            if raw_roll.isdigit():
                max_roll = max(max_roll, int(raw_roll))
    return f"{max_roll + 1:02d}"


def _get_erp_secret():
    raw_secret = (
        os.environ.get("ERP_SECRET", "").strip()
        or ADMIN_PASSWORD
        or os.environ.get("ADMIN_PASSWORD", "").strip()
        or "vijayabharathi-erp-2026-secret"
    )
    return hashlib.sha256(raw_secret.encode("utf-8")).digest()


def _b64url_encode(data_bytes):
    return base64.urlsafe_b64encode(data_bytes).rstrip(b"=").decode("ascii")


def _b64url_decode(data_str):
    padding = "=" * (-len(data_str) % 4)
    return base64.urlsafe_b64decode((data_str + padding).encode("ascii"))


def _sign_erp_token(user_payload):
    body = {
        "username": user_payload.get("username", ""),
        "role": user_payload.get("role", ""),
        "name": user_payload.get("name", ""),
        "title": user_payload.get("title", ""),
        "assignedGrade": user_payload.get("assignedGrade", ""),
        "assignedSection": user_payload.get("assignedSection", ""),
        "admissionNo": user_payload.get("admissionNo", ""),
        "exp": int(time.time()) + 7 * 24 * 60 * 60,
    }
    encoded = _b64url_encode(json.dumps(body, separators=(",", ":"), sort_keys=True).encode("utf-8"))
    sig = hmac.new(_get_erp_secret(), encoded.encode("ascii"), hashlib.sha256).digest()
    return f"{encoded}.{_b64url_encode(sig)}"


def _decode_erp_token_raw():
    token = (request.headers.get("X-ERP-Token") or "").strip()
    if not token:
        auth_header = (request.headers.get("Authorization") or "").strip()
        if auth_header.startswith("Bearer erp."):
            token = auth_header[len("Bearer erp.") :].strip()
        elif auth_header.startswith("Bearer "):
            candidate = auth_header[len("Bearer ") :].strip()
            if "." in candidate and candidate.count(".") == 1:
                token = candidate
    elif token.startswith("erp."):
        token = token[len("erp.") :]

    if not token or "." not in token:
        return None
    try:
        encoded, sig_b64 = token.split(".", 1)
        expected_sig = hmac.new(_get_erp_secret(), encoded.encode("ascii"), hashlib.sha256).digest()
        provided_sig = _b64url_decode(sig_b64)
        if not hmac.compare_digest(expected_sig, provided_sig):
            return None
        payload = json.loads(_b64url_decode(encoded).decode("utf-8"))
        if int(payload.get("exp", 0)) < int(time.time()):
            return None
        return payload
    except Exception:
        return None


def verify_erp_token():
    try:
        g._erp_deactivated = False
    except RuntimeError:
        pass
    payload = _decode_erp_token_raw()
    if not payload:
        return None
    role = payload.get("role", "")
    if role == "teacher":
        teacher_rec = _get_teacher(payload.get("username", ""))
        if not teacher_rec or str(teacher_rec.get("status") or "Active").strip().lower() != "active":
            try:
                g._erp_deactivated = True
            except RuntimeError:
                pass
            return None
        live_grade = _parse_teacher_grade_scope(teacher_rec.get("assignedGrade"))
        live_section = _parse_teacher_section_scope(teacher_rec.get("assignedSection"))
        return {
            "username": str(teacher_rec.get("username") or payload.get("username", "")),
            "role": "teacher",
            "name": str(teacher_rec.get("name") or payload.get("name", "")),
            "title": str(teacher_rec.get("title") or payload.get("title", "")),
            "assignedGrade": live_grade,
            "assignedSection": live_section,
            "admissionNo": "",
        }
    return {
        "username": payload.get("username", ""),
        "role": role,
        "name": payload.get("name", ""),
        "title": payload.get("title", ""),
        "assignedGrade": payload.get("assignedGrade", ""),
        "assignedSection": payload.get("assignedSection", ""),
        "admissionNo": payload.get("admissionNo", ""),
    }


@app.before_request
def _check_erp_teacher_active_hook():
    if request.method == "OPTIONS":
        return None
    path = request.path or ""
    if path.startswith("/api/erp/") and path not in ("/api/erp/login", "/api/erp/logout"):
        verify_erp_token()
        if getattr(g, "_erp_deactivated", False):
            return _no_store_json(
                {
                    "error": "Your teacher account has been deactivated by the Principal.",
                    "code": "ACCOUNT_DEACTIVATED",
                },
                status=403,
            )
    return None


def _check_teacher_class_access(user, grade, section):
    if user.get("role") != "teacher":
        return None
    t_grade = str(user.get("assignedGrade") or "").strip()
    t_section = str(user.get("assignedSection") or "").strip().upper()
    if not t_grade or not t_section:
        return ({"error": "No class/section scope assigned to this teacher account. Contact Principal."}, 403)
    grade_ok = (t_grade.upper() == "ALL") or (str(grade or "").strip() == t_grade)
    section_ok = (t_section == "ALL") or (str(section or "").strip().upper() == t_section)
    if not (grade_ok and section_ok):
        scope_label = f"{'All Classes' if t_grade.upper() == 'ALL' else t_grade} - {'All Sections' if t_section == 'ALL' else 'Section ' + t_section}"
        return ({"error": f"Access denied. Your account is limited to {scope_label}."}, 403)
    return None


def _parse_required_teacher_section(raw_section):
    cleaned = re.sub(r"^SECTION\s*", "", str(raw_section or "").strip().upper())
    sec = re.sub(r"[^A-Z]", "", cleaned)
    if sec and sec[0] in ("A", "B", "C", "D"):
        return sec[0]
    return ""


def _parse_teacher_grade_scope(raw_grade):
    cleaned = str(raw_grade or "").strip()
    if not cleaned:
        return ""
    if cleaned.upper() in ("ALL", "ALL CLASSES"):
        return "ALL"
    return _normalize_erp_grade(cleaned)


def _parse_teacher_section_scope(raw_section):
    cleaned = str(raw_section or "").strip().upper()
    if not cleaned:
        return ""
    if cleaned in ("ALL", "ALL SECTIONS"):
        return "ALL"
    return _parse_required_teacher_section(cleaned)


def _resolve_grade_section_for_user(user, raw_grade, raw_section, default_grade="Class 9", default_section="A"):
    if user.get("role") == "teacher":
        t_grade = str(user.get("assignedGrade") or "").strip()
        t_section = str(user.get("assignedSection") or "").strip().upper()
        has_g = raw_grade is not None and str(raw_grade).strip() != ""
        has_s = raw_section is not None and str(raw_section).strip() != ""
        if has_g:
            grade = _normalize_erp_grade(raw_grade) or str(raw_grade).strip()
        else:
            grade = default_grade if t_grade.upper() == "ALL" else t_grade
        if has_s:
            section = _normalize_erp_section(raw_section)
        else:
            section = default_section if t_section == "ALL" else t_section
        access_err = _check_teacher_class_access(user, grade, section)
        return grade, section, access_err
    grade = _normalize_erp_grade(raw_grade or default_grade)
    section = _normalize_erp_section(raw_section or default_section)
    return grade, section, None


def _verify_student_class_scope(user, student, grade, section):
    access_err = _check_teacher_class_access(user, grade, section)
    if access_err:
        return access_err
    stu_grade = _normalize_erp_grade(student.get("grade")) or str(student.get("grade") or "").strip()
    stu_section = _normalize_erp_section(student.get("section") or "A")
    stu_access_err = _check_teacher_class_access(user, stu_grade, stu_section)
    if stu_access_err:
        return stu_access_err
    if stu_grade != grade or stu_section != section:
        adm = str(student.get("admissionNo") or "").strip().upper()
        status = 403 if user.get("role") == "teacher" else 400
        return ({"error": f"Student {adm} belongs to {stu_grade} - Section {stu_section}, not {grade} - Section {section}."}, status)
    return None


def _get_teacher(username):
    clean_username = str(username or "").strip().lower()
    if not clean_username:
        return None
    doc_id = _safe_erp_doc_id(clean_username)
    db_client = _get_active_firestore_db()
    if db_client is not None:
        try:
            snap = db_client.collection("erp_teachers").document(doc_id).get()
            if snap.exists:
                item = snap.to_dict() or {}
                item.setdefault("id", snap.id)
                return item
        except Exception:
            pass
    try:
        teachers = _get_all_teachers()
        return next(
            (t for t in teachers if str(t.get("username") or "").strip().lower() == clean_username),
            None,
        )
    except Exception:
        return None


def _draft_doc_id(username, module, scope_key):
    return _safe_erp_doc_id(f"{str(username or '').strip().lower()}__{module}__{scope_key}")


def _clear_erp_draft(username, module, scope_key):
    try:
        doc_id = _draft_doc_id(username, module, scope_key)
        _delete_erp_doc("erp_drafts", ERP_DRAFTS_TMP_FILE, doc_id)
    except Exception:
        pass


def _get_all_teachers():
    teachers = _load_erp_collection("erp_teachers", ERP_TEACHERS_TMP_FILE)
    teachers.sort(key=lambda t: (str(t.get("name") or "").lower(), str(t.get("username") or "").lower()))
    return teachers


def _save_teacher(username, record):
    clean_username = str(username or "").strip().lower()
    doc_id = _safe_erp_doc_id(clean_username)
    return _save_erp_doc("erp_teachers", ERP_TEACHERS_TMP_FILE, doc_id, record)


def _delete_teacher(username):
    clean_username = str(username or "").strip().lower()
    doc_id = _safe_erp_doc_id(clean_username)
    return _delete_erp_doc("erp_teachers", ERP_TEACHERS_TMP_FILE, doc_id)


def _format_teacher_record(t):
    return {
        "id": str(t.get("id") or _safe_erp_doc_id(t.get("username") or "")),
        "username": str(t.get("username") or "").strip().lower(),
        "password": str(t.get("password") or ""),
        "name": str(t.get("name") or ""),
        "title": str(t.get("title") or "Class Teacher"),
        "assignedGrade": str(t.get("assignedGrade") or ""),
        "assignedSection": str(t.get("assignedSection") or ""),
        "status": "Inactive" if str(t.get("status") or "Active").strip().lower() == "inactive" else "Active",
        "createdAt": str(t.get("createdAt") or ""),
        "updatedAt": str(t.get("updatedAt") or ""),
    }


@app.route("/api/erp/login", methods=["POST"])
def erp_login():
    _ensure_erp_seeded()
    data = request.get_json(silent=True) or {}
    login_type = str(data.get("loginType") or data.get("mode") or "").strip().lower()

    if login_type == "parent":
        admission_no = str(data.get("admissionNo") or "").strip()
        submitted_dob = _normalize_dob(data.get("birthDate"))
        if not _normalize_admission_no_token(admission_no) or not submitted_dob:
            return jsonify({"error": "Admission Number and Date of Birth do not match our records."}), 401

        try:
            students = _load_erp_collection("erp_students", ERP_STUDENTS_TMP_FILE)
        except RuntimeError as e:
            return jsonify({"error": str(e)}), 500
        student = _find_student_by_admission_no(students, admission_no)
        if not student or student.get("status") == "Deleted":
            return jsonify({"error": "Admission Number and Date of Birth do not match our records."}), 401

        stored_dob = _normalize_dob(student.get("birthDate"))
        if not stored_dob or stored_dob != submitted_dob:
            return jsonify({"error": "Admission Number and Date of Birth do not match our records."}), 401

        user_payload = {
            "username": student["admissionNo"],
            "role": "parent",
            "name": student["studentName"],
            "title": f"{student['grade']} - Section {student['section']}",
            "assignedGrade": student["grade"],
            "assignedSection": student["section"],
            "admissionNo": student["admissionNo"],
        }
        token = _sign_erp_token(user_payload)
        _log_audit_event("LOGIN", user_payload, target=student["admissionNo"], details={"loginType": "parent"})
        return _no_store_json({"success": True, "token": token, "user": user_payload})

    if login_type == "staff":
        username = str(data.get("username") or "").strip().lower()
        password = str(data.get("password") or "").strip()

        if not username or not password:
            return jsonify({"error": "Staff ID and password are required."}), 401

        principal_username = str(HARDCODED_ERP_PRINCIPAL.get("username") or "principal").strip().lower()
        if username == principal_username:
            dict_password = str(HARDCODED_ERP_PRINCIPAL.get("password") or "")
            env_admin_pw = ADMIN_PASSWORD or os.environ.get("ADMIN_PASSWORD", "").strip()
            valid_principal = (
                (bool(dict_password) and hmac.compare_digest(password, dict_password))
                or (bool(env_admin_pw) and hmac.compare_digest(password, env_admin_pw))
            )
            if not valid_principal:
                return jsonify({"error": "Invalid Staff ID or password."}), 401

            user_payload = {
                "username": principal_username,
                "role": "principal",
                "name": str(HARDCODED_ERP_PRINCIPAL.get("name") or "Principal Office"),
                "title": str(HARDCODED_ERP_PRINCIPAL.get("title") or "Principal / Admin"),
                "assignedGrade": "",
                "assignedSection": "",
                "admissionNo": "",
            }
            token = _sign_erp_token(user_payload)
            _log_audit_event("LOGIN", user_payload, target=principal_username, details={"loginType": "staff"})
            return _no_store_json({"success": True, "token": token, "user": user_payload})

        try:
            teachers = _get_all_teachers()
        except RuntimeError as e:
            return jsonify({"error": str(e)}), 500

        teacher_entry = next(
            (t for t in teachers if str(t.get("username") or "").strip().lower() == username),
            None,
        )
        if not teacher_entry:
            return jsonify({"error": "Invalid Staff ID or password."}), 401

        if str(teacher_entry.get("status") or "Active").strip().lower() == "inactive":
            return jsonify({"error": "Your teacher account is inactive. Please contact the Principal."}), 403

        stored_pw = str(teacher_entry.get("password") or "")
        valid_teacher = bool(stored_pw) and hmac.compare_digest(password, stored_pw)
        if not valid_teacher:
            return jsonify({"error": "Invalid Staff ID or password."}), 401

        assigned_grade = _parse_teacher_grade_scope(teacher_entry.get("assignedGrade"))
        assigned_section = _parse_teacher_section_scope(teacher_entry.get("assignedSection"))

        user_payload = {
            "username": username,
            "role": "teacher",
            "name": str(teacher_entry.get("name") or username),
            "title": str(teacher_entry.get("title") or "Class Teacher"),
            "assignedGrade": assigned_grade,
            "assignedSection": assigned_section,
            "admissionNo": "",
        }
        token = _sign_erp_token(user_payload)
        _log_audit_event(
            "LOGIN",
            user_payload,
            target=username,
            details={"loginType": "staff", "assignedGrade": assigned_grade, "assignedSection": assigned_section},
        )
        return _no_store_json({"success": True, "token": token, "user": user_payload})

    return jsonify({"error": "Invalid loginType. Expected 'parent' or 'staff'."}), 400


@app.route("/api/erp/logout", methods=["POST"])
def erp_logout_route():
    payload = _decode_erp_token_raw()
    if payload:
        _log_audit_event(
            "LOGOUT",
            payload,
            target=str(payload.get("username") or ""),
        )
    return _no_store_json({"ok": True})


@app.route("/api/erp/drafts", methods=["GET", "PUT"])
def erp_drafts_route():
    user = verify_erp_token()
    if not user:
        return jsonify({"error": "Unauthorized"}), 401
    if user.get("role") not in ("principal", "teacher"):
        return jsonify({"error": "Forbidden"}), 403

    username = str(user.get("username") or "").strip().lower()
    if request.method == "GET":
        module = str(request.args.get("module") or "").strip().lower()
        scope_key = str(request.args.get("scopeKey") or "").strip()
        if not module or not scope_key:
            return jsonify({"error": "module and scopeKey are required."}), 400
        doc_id = _draft_doc_id(username, module, scope_key)
        db_client = _get_active_firestore_db()
        if db_client is not None:
            try:
                snap = db_client.collection("erp_drafts").document(doc_id).get()
                return _no_store_json({"draft": snap.to_dict() if snap.exists else None})
            except Exception as e:
                return jsonify({"error": str(e)}), 500
        drafts = _read_erp_tmp_json(ERP_DRAFTS_TMP_FILE, [])
        match = next((d for d in drafts if d.get("id") == doc_id), None)
        return _no_store_json({"draft": match})

    data = request.get_json(silent=True) or {}
    module = str(data.get("module") or "").strip().lower()
    scope_key = str(data.get("scopeKey") or "").strip()
    draft_data = data.get("data")
    if module not in ("attendance", "marks") or not scope_key:
        return jsonify({"error": "Valid module ('attendance' or 'marks') and scopeKey are required."}), 400
    doc_id = _draft_doc_id(username, module, scope_key)
    now_iso = datetime.datetime.now(datetime.timezone.utc).isoformat().replace("+00:00", "Z")
    record = {
        "id": doc_id,
        "username": username,
        "module": module,
        "scopeKey": scope_key,
        "data": draft_data if isinstance(draft_data, dict) else {},
        "updatedAt": now_iso,
    }
    try:
        saved = _save_erp_doc("erp_drafts", ERP_DRAFTS_TMP_FILE, doc_id, record)
    except RuntimeError as e:
        return jsonify({"error": str(e)}), 500
    return _no_store_json({"ok": True, "draft": saved})


@app.route("/api/erp/me", methods=["GET"])
def erp_me():
    user = verify_erp_token()
    if not user:
        return jsonify({"error": "Unauthorized"}), 401

    _ensure_erp_seeded()
    try:
        students = _sort_erp_students(_load_erp_collection("erp_students", ERP_STUDENTS_TMP_FILE))
    except RuntimeError as e:
        return jsonify({"error": str(e)}), 500

    if user.get("role") == "parent":
        target_adm = str(user.get("admissionNo") or "").strip().upper()
        student = next(
            (s for s in students if str(s.get("admissionNo") or "").strip().upper() == target_adm),
            None,
        )
        if not student:
            return jsonify({"error": "Student record not found"}), 404
        return _no_store_json({"user": user, "summary": {"student": _normalize_student_record(student)}})

    active_students = [s for s in students if s.get("status", "Active") == "Active"]
    class_counts = {}
    section_counts = {}
    iit_students = 0
    for stu in active_students:
        grade = stu.get("grade", "")
        section = stu.get("section", "A")
        if grade:
            class_counts[grade] = class_counts.get(grade, 0) + 1
            sec_key = f"{grade} - {section}"
            section_counts[sec_key] = section_counts.get(sec_key, 0) + 1
        if is_iit_eligible(grade, section):
            iit_students += 1

    return _no_store_json({
        "user": user,
        "summary": {
            "totalStudents": len(students),
            "activeStudents": len(active_students),
            "classesCovered": len(class_counts),
            "classCounts": class_counts,
            "sectionCounts": section_counts,
            "iitStudents": iit_students,
            "streamCounts": {"IIT": iit_students, "IIT_FOUNDATION": iit_students},
        },
    })


@app.route("/api/erp/teachers", methods=["GET", "POST"])
def erp_teachers_collection_route():
    user = verify_erp_token()
    if not user:
        return jsonify({"error": "Unauthorized"}), 401
    if user.get("role") != "principal":
        return jsonify({"error": "Only the Principal can manage teacher logins."}), 403

    try:
        teachers = _get_all_teachers()
    except RuntimeError as e:
        return jsonify({"error": str(e)}), 500

    if request.method == "GET":
        return _no_store_json({"teachers": [_format_teacher_record(t) for t in teachers]})

    data = request.get_json(silent=True) or {}
    username = str(data.get("username") or "").strip().lower()
    password = str(data.get("password") or "").strip()
    name = str(data.get("name") or "").strip()
    title = str(data.get("title") or "Class Teacher").strip() or "Class Teacher"
    raw_grade = str(data.get("assignedGrade") or "").strip()
    raw_section = str(data.get("assignedSection") or "").strip()
    raw_status = str(data.get("status") or "Active").strip().lower()
    status = "Inactive" if raw_status == "inactive" else "Active"

    if not username or not re.match(r"^[a-z0-9._-]{2,40}$", username):
        return jsonify({"error": "Login ID must be 2-40 characters using letters, numbers, '.', '_', or '-'."}), 400
    if username == str(HARDCODED_ERP_PRINCIPAL.get("username") or "principal").strip().lower():
        return jsonify({"error": "Login ID 'principal' is reserved for the Principal account."}), 400
    if not name:
        return jsonify({"error": "Teacher Full Name is required."}), 400
    if not password:
        return jsonify({"error": "Password is required."}), 400

    if any(str(t.get("username") or "").strip().lower() == username for t in teachers):
        return jsonify({"error": f"Teacher Login ID '{username}' already exists."}), 409

    assigned_grade = _parse_teacher_grade_scope(raw_grade)
    if not raw_grade or not assigned_grade:
        return jsonify({"error": "Assigned Class (assignedGrade) is required ('ALL' or a valid class)."}), 400
    assigned_section = _parse_teacher_section_scope(raw_section)
    if not raw_section or not assigned_section:
        return jsonify({"error": "Assigned Section (assignedSection) is required ('ALL', A, B, C, or D)."}), 400

    now_iso = datetime.datetime.now(datetime.timezone.utc).isoformat().replace("+00:00", "Z")
    record = {
        "id": _safe_erp_doc_id(username),
        "username": username,
        "password": password,
        "name": name,
        "title": title,
        "assignedGrade": assigned_grade,
        "assignedSection": assigned_section,
        "status": status,
        "createdAt": now_iso,
        "updatedAt": now_iso,
    }
    try:
        saved = _save_teacher(username, record)
    except RuntimeError as e:
        return jsonify({"error": str(e)}), 500

    _log_audit_event(
        "TEACHER_CREATE",
        user,
        target=username,
        details={"name": name, "assignedGrade": assigned_grade, "assignedSection": assigned_section, "status": status},
    )
    return _no_store_json({"success": True, "teacher": _format_teacher_record(saved)}, status=201)


@app.route("/api/erp/teachers/<path:username>", methods=["PUT", "DELETE"])
def erp_teacher_detail_route(username):
    user = verify_erp_token()
    if not user:
        return jsonify({"error": "Unauthorized"}), 401
    if user.get("role") != "principal":
        return jsonify({"error": "Only the Principal can manage teacher logins."}), 403

    target_username = str(username or "").strip().lower()
    if not target_username:
        return jsonify({"error": "Teacher username is required."}), 400
    if target_username == str(HARDCODED_ERP_PRINCIPAL.get("username") or "principal").strip().lower():
        return jsonify({"error": "The Principal account cannot be modified here."}), 400

    try:
        teachers = _get_all_teachers()
    except RuntimeError as e:
        return jsonify({"error": str(e)}), 500

    existing = next(
        (t for t in teachers if str(t.get("username") or "").strip().lower() == target_username),
        None,
    )
    if not existing:
        return jsonify({"error": "Teacher account not found."}), 404

    if request.method == "DELETE":
        try:
            _delete_teacher(target_username)
        except RuntimeError as e:
            return jsonify({"error": str(e)}), 500
        _log_audit_event(
            "TEACHER_DELETE",
            user,
            target=target_username,
            details={"name": existing.get("name", "")},
        )
        return _no_store_json({"success": True, "deleted": True})

    data = request.get_json(silent=True) or {}
    updated = dict(existing)
    password_changed = False

    if "name" in data:
        new_name = str(data.get("name") or "").strip()
        if not new_name:
            return jsonify({"error": "Teacher Full Name cannot be empty."}), 400
        updated["name"] = new_name

    if "title" in data:
        updated["title"] = str(data.get("title") or "Class Teacher").strip() or "Class Teacher"

    if "password" in data:
        new_pw = str(data.get("password") or "").strip()
        if new_pw:
            updated["password"] = new_pw
            password_changed = True

    if "assignedGrade" in data:
        raw_grade = str(data.get("assignedGrade") or "").strip()
        norm_g = _parse_teacher_grade_scope(raw_grade)
        if not raw_grade or not norm_g:
            return jsonify({"error": "Assigned Class (assignedGrade) is required ('ALL' or a valid class)."}), 400
        updated["assignedGrade"] = norm_g

    if "assignedSection" in data:
        raw_sec = str(data.get("assignedSection") or "").strip()
        norm_s = _parse_teacher_section_scope(raw_sec)
        if not raw_sec or not norm_s:
            return jsonify({"error": "Assigned Section (assignedSection) is required ('ALL', A, B, C, or D)."}), 400
        updated["assignedSection"] = norm_s

    final_grade = _parse_teacher_grade_scope(updated.get("assignedGrade"))
    final_section = _parse_teacher_section_scope(updated.get("assignedSection"))
    if not final_grade or not final_section:
        return jsonify({"error": "Both Assigned Class and Assigned Section are required for teacher accounts."}), 400
    updated["assignedGrade"] = final_grade
    updated["assignedSection"] = final_section

    prev_status = "Inactive" if str(existing.get("status") or "Active").strip().lower() == "inactive" else "Active"
    if "status" in data:
        updated["status"] = (
            "Inactive" if str(data.get("status") or "").strip().lower() == "inactive" else "Active"
        )
    new_status = "Inactive" if str(updated.get("status") or "Active").strip().lower() == "inactive" else "Active"

    updated["username"] = target_username
    updated["updatedAt"] = datetime.datetime.now(datetime.timezone.utc).isoformat().replace("+00:00", "Z")

    try:
        saved = _save_teacher(target_username, updated)
    except RuntimeError as e:
        return jsonify({"error": str(e)}), 500

    audit_details = {
        "name": updated.get("name", ""),
        "assignedGrade": final_grade,
        "assignedSection": final_section,
        "status": new_status,
        "passwordChanged": password_changed,
    }
    if prev_status != new_status:
        _log_audit_event(
            "TEACHER_ACTIVATE" if new_status == "Active" else "TEACHER_DEACTIVATE",
            user,
            target=target_username,
            details=audit_details,
        )
    elif password_changed:
        _log_audit_event("TEACHER_PASSWORD_RESET", user, target=target_username, details=audit_details)
    else:
        _log_audit_event("TEACHER_UPDATE", user, target=target_username, details=audit_details)

    return _no_store_json({"success": True, "teacher": _format_teacher_record(saved)})


@app.route("/api/erp/students", methods=["GET", "POST"])
def erp_students_route():
    user = verify_erp_token()
    if not user:
        return jsonify({"error": "Unauthorized"}), 401

    _ensure_erp_seeded()
    try:
        students = _sort_erp_students(_load_erp_collection("erp_students", ERP_STUDENTS_TMP_FILE))
    except RuntimeError as e:
        return jsonify({"error": str(e)}), 500

    storage_mode = "firestore" if _get_active_firestore_db() is not None else "tmp_fallback"

    if request.method == "GET":
        if user.get("role") == "parent":
            target_adm = str(user.get("admissionNo") or "").strip().upper()
            own = [
                _normalize_student_record(s)
                for s in students
                if str(s.get("admissionNo") or "").strip().upper() == target_adm
            ]
            return _no_store_json({"students": own, "storage": storage_mode})

        grade_filter = str(request.args.get("grade") or "").strip()
        section_filter = str(request.args.get("section") or "").strip().upper()
        status_filter = str(request.args.get("status") or "").strip()
        q = str(request.args.get("q") or "").strip().lower()

        if user.get("role") == "teacher":
            t_grade = str(user.get("assignedGrade") or "").strip()
            t_section = str(user.get("assignedSection") or "").strip().upper()
            has_req_grade = bool(grade_filter and grade_filter.lower() != "all")
            has_req_section = bool(section_filter and section_filter.upper() != "ALL")
            req_grade = (_normalize_erp_grade(grade_filter) or grade_filter) if has_req_grade else (
                "" if t_grade.upper() == "ALL" else t_grade
            )
            req_section = _normalize_erp_section(section_filter) if has_req_section else (
                "" if t_section == "ALL" else t_section
            )
            access_err = _check_teacher_class_access(
                user,
                req_grade or ("Class 9" if t_grade.upper() == "ALL" else t_grade),
                req_section or ("A" if t_section == "ALL" else t_section),
            )
            if access_err:
                return jsonify(access_err[0]), access_err[1]
            grade_filter = req_grade
            section_filter = req_section

        filtered = []
        for stu in students:
            if user.get("role") == "teacher" and _check_teacher_class_access(user, stu.get("grade"), stu.get("section")):
                continue
            if grade_filter and grade_filter != "All" and stu.get("grade") != grade_filter:
                continue
            if section_filter and section_filter != "ALL" and str(stu.get("section") or "").upper() != section_filter:
                continue
            if status_filter and status_filter != "All" and stu.get("status") != status_filter:
                continue
            if q:
                hay = " ".join([
                    str(stu.get("admissionNo", "")),
                    str(stu.get("studentName", "")),
                    str(stu.get("guardianName", "")),
                    str(stu.get("phone", "")),
                ]).lower()
                if q not in hay:
                    continue
            filtered.append(_normalize_student_record(stu))

        return _no_store_json({"students": filtered, "storage": storage_mode})

    # POST: Create new student (principal only)
    role = user.get("role")
    if role != "principal":
        return jsonify({"error": "Only the Principal can create student records."}), 403

    data = request.get_json(silent=True) or {}
    student_name = str(data.get("studentName") or "").strip()
    grade = _normalize_erp_grade(data.get("grade"))
    section = _normalize_erp_section(data.get("section"))
    birth_date = _normalize_dob(data.get("birthDate"))

    if not student_name or not grade or not section or not birth_date:
        return jsonify({"error": "studentName, valid grade, section, and birthDate (YYYY-MM-DD) are required."}), 400

    if role == "teacher" and user.get("assignedGrade"):
        if grade != user.get("assignedGrade") or (
            user.get("assignedSection") and section != user.get("assignedSection")
        ):
            return jsonify({
                "error": f"Class Teacher access restricted to {user.get('assignedGrade')} Section {user.get('assignedSection')}."
            }), 403

    admission_no = str(data.get("admissionNo") or "").strip().upper() or _next_admission_no(students)
    if any(str(s.get("admissionNo") or "").strip().upper() == admission_no for s in students):
        return jsonify({"error": f"Admission No. {admission_no} already exists."}), 409

    roll_no = str(data.get("rollNo") or "").strip() or _next_roll_no(students, grade, section)
    stream = "IIT" if is_iit_eligible(grade, section) else ""
    gender = "Female" if str(data.get("gender") or "").strip().lower() == "female" else "Male"
    status = "Inactive" if str(data.get("status") or "Active").strip() == "Inactive" else "Active"
    now_iso = datetime.datetime.now(datetime.timezone.utc).isoformat().replace("+00:00", "Z")
    doc_id = _safe_student_doc_id(admission_no)

    new_student = {
        "id": doc_id,
        "admissionNo": admission_no,
        "rollNo": roll_no,
        "studentName": student_name,
        "grade": grade,
        "section": section,
        "stream": stream,
        "gender": gender,
        "guardianName": str(data.get("guardianName") or "").strip(),
        "phone": str(data.get("phone") or "").strip(),
        "email": str(data.get("email") or "").strip(),
        "birthDate": birth_date,
        "address": str(data.get("address") or "").strip(),
        "status": status,
        "createdAt": now_iso,
        "updatedAt": now_iso,
    }
    try:
        saved = _save_erp_doc("erp_students", ERP_STUDENTS_TMP_FILE, doc_id, new_student)
    except RuntimeError as e:
        return jsonify({"error": str(e)}), 500
    _log_audit_event(
        "STUDENT_CREATE",
        user,
        target=admission_no,
        details={"studentName": student_name, "grade": grade, "section": section},
    )
    return _no_store_json({"ok": True, "success": True, "student": saved, "storage": storage_mode}, status=201)


@app.route("/api/erp/students/<path:admission_no>", methods=["PUT", "DELETE"])
def erp_student_detail_route(admission_no):
    user = verify_erp_token()
    if not user:
        return jsonify({"error": "Unauthorized"}), 401

    _ensure_erp_seeded()
    norm_adm = str(admission_no or "").strip().upper()
    try:
        try:
            students = _load_erp_collection("erp_students", ERP_STUDENTS_TMP_FILE)
        except RuntimeError as e:
            return jsonify({"error": str(e)}), 500
    except RuntimeError as e:
        return jsonify({"error": str(e)}), 500

    existing = next(
        (s for s in students if str(s.get("admissionNo") or "").strip().upper() == norm_adm),
        None,
    )
    if not existing:
        return jsonify({"error": "Student not found"}), 404

    doc_id = str(existing.get("id") or _safe_student_doc_id(existing["admissionNo"]))
    storage_mode = "firestore" if _get_active_firestore_db() is not None else "tmp_fallback"

    role = user.get("role")
    if request.method == "PUT":
        if role != "principal":
            return jsonify({"error": "Only the Principal can update student records."}), 403

        data = request.get_json(silent=True) or {}
        updated = dict(existing)

        if "studentName" in data and str(data.get("studentName") or "").strip():
            updated["studentName"] = str(data["studentName"]).strip()
        if "grade" in data:
            new_grade = _normalize_erp_grade(data.get("grade"))
            if not new_grade:
                return jsonify({"error": f"Invalid grade: {data.get('grade')}"}), 400
            updated["grade"] = new_grade
        elif updated.get("grade"):
            updated["grade"] = _normalize_erp_grade(updated.get("grade")) or updated.get("grade")
        if "section" in data:
            updated["section"] = _normalize_erp_section(data.get("section"))
        else:
            updated["section"] = _normalize_erp_section(updated.get("section"))
        if "rollNo" in data:
            updated["rollNo"] = str(data.get("rollNo") or "").strip()
        updated["stream"] = "IIT" if is_iit_eligible(updated.get("grade"), updated.get("section")) else ""
        if "gender" in data:
            updated["gender"] = "Female" if str(data.get("gender") or "").strip().lower() == "female" else "Male"
        if "guardianName" in data:
            updated["guardianName"] = str(data.get("guardianName") or "").strip()
        if "phone" in data:
            updated["phone"] = str(data.get("phone") or "").strip()
        if "email" in data:
            updated["email"] = str(data.get("email") or "").strip()
        if "address" in data:
            updated["address"] = str(data.get("address") or "").strip()
        if "status" in data:
            updated["status"] = "Inactive" if str(data.get("status") or "").strip() == "Inactive" else "Active"
        if "birthDate" in data:
            raw_dob = str(data.get("birthDate") or "").strip()
            if raw_dob == "":
                updated["birthDate"] = ""
            else:
                norm_dob = _normalize_dob(raw_dob)
                if not norm_dob:
                    return jsonify({"error": "Invalid birthDate format. Expected YYYY-MM-DD."}), 400
                updated["birthDate"] = norm_dob
        elif updated.get("birthDate"):
            norm_existing_dob = _normalize_dob(updated.get("birthDate"))
            if norm_existing_dob:
                updated["birthDate"] = norm_existing_dob

        if role == "teacher" and user.get("assignedGrade"):
            if updated.get("grade") != user.get("assignedGrade") or (
                user.get("assignedSection") and updated.get("section") != user.get("assignedSection")
            ):
                return jsonify({"error": "Teachers cannot move students outside their assigned class and section."}), 403

        updated["id"] = doc_id
        updated["updatedAt"] = datetime.datetime.now(datetime.timezone.utc).isoformat().replace("+00:00", "Z")
        try:
            saved = _save_erp_doc("erp_students", ERP_STUDENTS_TMP_FILE, doc_id, updated)
        except RuntimeError as e:
            return jsonify({"error": str(e)}), 500
        _log_audit_event(
            "STUDENT_UPDATE",
            user,
            target=existing["admissionNo"],
            details={"studentName": updated.get("studentName"), "grade": updated.get("grade"), "section": updated.get("section")},
        )
        return _no_store_json({"ok": True, "success": True, "student": saved, "storage": storage_mode})

    # DELETE: Principal only
    if role != "principal":
        return jsonify({"error": "Only Principal / Admin can remove or deactivate students."}), 403

    hard_delete = str(request.args.get("hard") or "").strip().lower() == "true"
    if hard_delete:
        try:
            _delete_erp_doc("erp_students", ERP_STUDENTS_TMP_FILE, doc_id)
        except RuntimeError as e:
            return jsonify({"error": str(e)}), 500
        _log_audit_event(
            "STUDENT_DELETE",
            user,
            target=existing["admissionNo"],
            details={"hardDelete": True, "studentName": existing.get("studentName")},
        )
        return _no_store_json({"ok": True, "success": True, "deleted": True, "admissionNo": existing["admissionNo"], "storage": storage_mode})

    updated = dict(existing)
    updated["id"] = doc_id
    updated["status"] = "Active" if existing.get("status") == "Inactive" else "Inactive"
    updated["updatedAt"] = datetime.datetime.now(datetime.timezone.utc).isoformat().replace("+00:00", "Z")
    try:
        saved = _save_erp_doc("erp_students", ERP_STUDENTS_TMP_FILE, doc_id, updated)
    except RuntimeError as e:
        return jsonify({"error": str(e)}), 500
    _log_audit_event(
        "STUDENT_DELETE",
        user,
        target=existing["admissionNo"],
        details={"hardDelete": False, "newStatus": updated["status"], "studentName": existing.get("studentName")},
    )
    return _no_store_json({"ok": True, "success": True, "student": saved, "storage": storage_mode})


def _process_bulk_student_rows(rows, user):
    role = user.get("role")
    existing_list = _load_erp_collection("erp_students", ERP_STUDENTS_TMP_FILE)
    by_adm = {str(s.get("admissionNo") or "").strip().upper(): s for s in existing_list if s.get("admissionNo")}
    working_list = list(existing_list)

    imported = 0
    updated_count = 0
    skipped = 0
    errors = []
    to_persist = {}
    now_iso = datetime.datetime.now(datetime.timezone.utc).isoformat().replace("+00:00", "Z")

    for idx, row in enumerate(rows, start=1):
        if not isinstance(row, dict):
            errors.append({"row": idx, "error": "Invalid row object"})
            skipped += 1
            continue

        student_name = str(row.get("studentName") or "").strip()
        grade = _normalize_erp_grade(row.get("grade") or row.get("className"))
        section = _normalize_erp_section(row.get("section"))

        if not student_name or not grade:
            errors.append({"row": idx, "error": "Missing studentName or valid grade"})
            skipped += 1
            continue

        if role == "teacher" and user.get("assignedGrade"):
            if grade != user.get("assignedGrade") or (
                user.get("assignedSection") and section != user.get("assignedSection")
            ):
                errors.append({"row": idx, "error": f"Row grade/section outside teacher assignment ({user.get('assignedGrade')} - {user.get('assignedSection')})"})
                skipped += 1
                continue

        raw_dob = str(row.get("birthDate") or "").strip()
        birth_date = _normalize_dob(raw_dob) if raw_dob else "2013-01-01"
        if not birth_date:
            errors.append({"row": idx, "error": f"Invalid birthDate: {raw_dob}"})
            skipped += 1
            continue

        adm_no = str(row.get("admissionNo") or "").strip().upper()
        if not adm_no:
            adm_no = _next_admission_no(working_list)

        existing = by_adm.get(adm_no)
        roll_no = str(row.get("rollNo") or (existing.get("rollNo") if existing else "") or "").strip()
        if not roll_no:
            roll_no = _next_roll_no(working_list, grade, section)

        stream = "IIT" if is_iit_eligible(grade, section) else ""
        raw_gender = str(row.get("gender") or (existing.get("gender") if existing else "Male") or "Male").strip().lower()
        gender = "Female" if raw_gender == "female" else "Male"
        raw_status = str(row.get("status") or (existing.get("status") if existing else "Active") or "Active").strip()
        status = "Inactive" if raw_status == "Inactive" else "Active"

        safe_adm_id = _safe_student_doc_id(adm_no)
        record = {
            "id": safe_adm_id,
            "admissionNo": adm_no,
            "rollNo": roll_no,
            "studentName": student_name,
            "grade": grade,
            "section": section,
            "stream": stream,
            "gender": gender,
            "guardianName": str(row.get("guardianName") or (existing.get("guardianName") if existing else "") or "").strip(),
            "phone": str(row.get("phone") or (existing.get("phone") if existing else "") or "").strip(),
            "email": str(row.get("email") or (existing.get("email") if existing else "") or "").strip(),
            "birthDate": birth_date,
            "address": str(row.get("address") or (existing.get("address") if existing else "") or "").strip(),
            "status": status,
            "createdAt": (existing.get("createdAt") if existing else None) or now_iso,
            "updatedAt": now_iso,
        }

        if existing:
            updated_count += 1
        else:
            imported += 1
            working_list.append(record)
        by_adm[adm_no] = record
        to_persist[safe_adm_id] = record

    if to_persist:
        _batch_save_erp_docs("erp_students", ERP_STUDENTS_TMP_FILE, to_persist)

    return {
        "success": True,
        "imported": imported,
        "updated": updated_count,
        "skipped": skipped,
        "errors": errors,
        "storage": "firestore" if _get_active_firestore_db() is not None else "tmp_fallback",
    }


IMPORT_HEADER_ALIASES = {
    "admissionno": "admissionNo",
    "admno": "admissionNo",
    "admissionnumber": "admissionNo",
    "admnno": "admissionNo",
    "rollno": "rollNo",
    "rollnumber": "rollNo",
    "roll": "rollNo",
    "studentname": "studentName",
    "name": "studentName",
    "fullname": "studentName",
    "pupilname": "studentName",
    "grade": "grade",
    "class": "grade",
    "classname": "grade",
    "std": "grade",
    "standard": "grade",
    "section": "section",
    "sec": "section",
    "stream": "stream",
    "track": "stream",
    "gender": "gender",
    "sex": "gender",
    "birthdate": "birthDate",
    "dob": "birthDate",
    "dateofbirth": "birthDate",
    "guardianname": "guardianName",
    "guardian": "guardianName",
    "parentname": "guardianName",
    "parent": "guardianName",
    "fathername": "guardianName",
    "mothername": "guardianName",
    "phone": "phone",
    "mobile": "phone",
    "mobileno": "phone",
    "phonenumber": "phone",
    "contact": "phone",
    "contactno": "phone",
    "email": "email",
    "emailid": "email",
    "address": "address",
    "residence": "address",
    "status": "status",
}


def _canonical_import_header(raw_header):
    cleaned = re.sub(r"[^a-z0-9]", "", str(raw_header or "").strip().lower())
    return IMPORT_HEADER_ALIASES.get(cleaned, str(raw_header or "").strip())


def _clean_import_cell(raw_val, field_key):
    val = str(raw_val or "").strip()
    if not val:
        return ""
    if re.match(r"^\d+\.0+$", val):
        val = val.split(".", 1)[0]
    if field_key == "birthDate" and not _normalize_dob(val):
        try:
            serial = float(val)
            if 1000 <= serial <= 90000:
                base_date = datetime.date(1899, 12, 30)
                converted = base_date + datetime.timedelta(days=int(serial))
                return converted.strftime("%Y-%m-%d")
        except (TypeError, ValueError):
            pass
    return val


def _rows_from_matrix(matrix):
    non_empty = [row for row in matrix if any(str(c or "").strip() for c in row)]
    if len(non_empty) < 2:
        return []
    headers = [_canonical_import_header(h) for h in non_empty[0]]
    parsed = []
    for raw_row in non_empty[1:]:
        item = {}
        has_val = False
        for idx, h in enumerate(headers):
            if not h:
                continue
            cell_raw = raw_row[idx] if idx < len(raw_row) else ""
            cleaned = _clean_import_cell(cell_raw, h)
            if cleaned:
                has_val = True
            item[h] = cleaned
        if has_val:
            parsed.append(item)
    return parsed


def _parse_csv_bytes(raw_bytes):
    try:
        text = raw_bytes.decode("utf-8-sig")
    except UnicodeDecodeError:
        text = raw_bytes.decode("latin-1")
    sample = text[:4096]
    delimiter = "\t" if ("\t" in sample and "," not in sample.splitlines()[0]) else ","
    reader = csv.reader(io.StringIO(text), delimiter=delimiter)
    return _rows_from_matrix(list(reader))


def _col_ref_to_index(cell_ref):
    letters = "".join(ch for ch in str(cell_ref or "") if ch.isalpha()).upper()
    if not letters:
        return None
    idx = 0
    for ch in letters:
        idx = idx * 26 + (ord(ch) - ord("A") + 1)
    return idx - 1


def _strip_xml_ns(tag):
    return tag.split("}", 1)[1] if "}" in tag else tag


def _parse_xlsx_bytes(raw_bytes):
    with zipfile.ZipFile(io.BytesIO(raw_bytes), "r") as zf:
        names = set(zf.namelist())
        names_lower = {n.lower(): n for n in names}

        shared_strings = []
        ss_name = names_lower.get("xl/sharedstrings.xml")
        if ss_name:
            ss_root = ET.fromstring(zf.read(ss_name))
            for si in ss_root:
                if _strip_xml_ns(si.tag) != "si":
                    continue
                parts = []
                for child in si:
                    ctag = _strip_xml_ns(child.tag)
                    if ctag == "t" and child.text:
                        parts.append(child.text)
                    elif ctag == "r":
                        for sub in child:
                            if _strip_xml_ns(sub.tag) == "t" and sub.text:
                                parts.append(sub.text)
                shared_strings.append("".join(parts))

        sheet_path = None
        # Resolve primary worksheet via workbook.xml + workbook.xml.rels when available
        wb_name = names_lower.get("xl/workbook.xml")
        wb_rels_name = names_lower.get("xl/_rels/workbook.xml.rels")
        if wb_name and wb_rels_name:
            try:
                wb_root = ET.fromstring(zf.read(wb_name))
                rel_root = ET.fromstring(zf.read(wb_rels_name))
                rel_map = {}
                for rel in rel_root:
                    if _strip_xml_ns(rel.tag) == "Relationship":
                        rid = rel.attrib.get("Id", "")
                        target = rel.attrib.get("Target", "").lstrip("/")
                        if rid and target:
                            full_target = target if target.startswith("xl/") else f"xl/{target}"
                            rel_map[rid] = full_target
                for elem in wb_root.iter():
                    if _strip_xml_ns(elem.tag) == "sheet":
                        rid = next(
                            (v for k, v in elem.attrib.items() if k == "r:id" or k.endswith("}id")),
                            "",
                        )
                        mapped = rel_map.get(rid)
                        if mapped and mapped.lower() in names_lower:
                            sheet_path = names_lower[mapped.lower()]
                            break
            except Exception:
                sheet_path = None

        if not sheet_path:
            if "xl/worksheets/sheet1.xml" in names_lower:
                sheet_path = names_lower["xl/worksheets/sheet1.xml"]
            else:
                candidates = sorted(
                    n for n in names if n.lower().startswith("xl/worksheets/sheet") and n.lower().endswith(".xml")
                )
                if candidates:
                    sheet_path = candidates[0]
        if not sheet_path:
            raise ValueError("No worksheet found in Excel file.")

        ws_root = ET.fromstring(zf.read(sheet_path))
        matrix = []
        for elem in ws_root.iter():
            if _strip_xml_ns(elem.tag) != "row":
                continue
            row_cells = {}
            seq_col = 0
            for c in elem:
                if _strip_xml_ns(c.tag) != "c":
                    continue
                col_idx = _col_ref_to_index(c.attrib.get("r"))
                if col_idx is None:
                    col_idx = seq_col
                seq_col = col_idx + 1

                cell_type = c.attrib.get("t", "")
                val_text = ""
                if cell_type == "inlineStr":
                    parts = [
                        t.text for t in c.iter()
                        if _strip_xml_ns(t.tag) == "t" and t.text
                    ]
                    val_text = "".join(parts)
                else:
                    v_el = next((ch for ch in c if _strip_xml_ns(ch.tag) == "v"), None)
                    raw_v = (v_el.text or "") if v_el is not None else ""
                    if cell_type == "s" and raw_v:
                        try:
                            s_idx = int(raw_v)
                            val_text = shared_strings[s_idx] if 0 <= s_idx < len(shared_strings) else ""
                        except ValueError:
                            val_text = raw_v
                    elif cell_type == "b":
                        val_text = "TRUE" if raw_v == "1" else "FALSE"
                    else:
                        val_text = raw_v
                row_cells[col_idx] = val_text

            if row_cells:
                max_col = max(row_cells.keys())
                matrix.append([row_cells.get(i, "") for i in range(max_col + 1)])

    return _rows_from_matrix(matrix)


def _xlsx_col_letter(idx):
    out = ""
    n = idx + 1
    while n > 0:
        n, rem = divmod(n - 1, 26)
        out = chr(65 + rem) + out
    return out


def _build_sample_students_xlsx():
    headers = [
        "Admission No",
        "Roll No",
        "Student Name",
        "Grade",
        "Section",
        "Stream",
        "Gender",
        "DOB",
        "Guardian Name",
        "Phone",
        "Address",
    ]
    sample_rows = [
        [
            "VBHS-2601",
            "1",
            "Aarav Kumar",
            "Class 9",
            "D",
            "IIT",
            "Male",
            "2012-04-15",
            "Ramesh Kumar",
            "9876543210",
            "Madanapalle",
        ],
        [
            "VBHS-2602",
            "2",
            "Ananya Reddy",
            "Class 8",
            "A",
            "",
            "Female",
            "2013-08-22",
            "Suresh Reddy",
            "9876543211",
            "Madanapalle",
        ],
    ]
    all_rows = [headers] + sample_rows
    col_widths = [16, 10, 22, 12, 10, 18, 10, 14, 20, 15, 18]
    cols_xml = "".join(
        f'<col min="{idx}" max="{idx}" width="{width}" customWidth="1"/>'
        for idx, width in enumerate(col_widths, start=1)
    )

    rows_xml = []
    for r_idx, row_vals in enumerate(all_rows, start=1):
        style_idx = "1" if r_idx == 1 else "0"
        cells_xml = []
        for c_idx, val in enumerate(row_vals):
            ref = f"{_xlsx_col_letter(c_idx)}{r_idx}"
            cells_xml.append(
                f'<c r="{ref}" s="{style_idx}" t="inlineStr"><is><t xml:space="preserve">{xml_escape(str(val))}</t></is></c>'
            )
        rows_xml.append(f'<row r="{r_idx}" spans="1:{len(headers)}">{"".join(cells_xml)}</row>')

    sheet_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
        'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
        f'<dimension ref="A1:{_xlsx_col_letter(len(headers) - 1)}{len(all_rows)}"/>'
        '<sheetViews><sheetView tabSelected="1" workbookViewId="0"/></sheetViews>'
        '<sheetFormatPr defaultRowHeight="15"/>'
        f'<cols>{cols_xml}</cols>'
        f'<sheetData>{"".join(rows_xml)}</sheetData>'
        '</worksheet>'
    )
    styles_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        '<fonts count="2">'
        '<font><sz val="11"/><name val="Calibri"/></font>'
        '<font><b/><sz val="11"/><name val="Calibri"/></font>'
        '</fonts>'
        '<fills count="2">'
        '<fill><patternFill patternType="none"/></fill>'
        '<fill><patternFill patternType="gray125"/></fill>'
        '</fills>'
        '<borders count="1">'
        '<border><left/><right/><top/><bottom/><diagonal/></border>'
        '</borders>'
        '<cellStyleXfs count="1">'
        '<xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>'
        '</cellStyleXfs>'
        '<cellXfs count="2">'
        '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'
        '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>'
        '</cellXfs>'
        '<cellStyles count="1">'
        '<cellStyle name="Normal" xfId="0" builtinId="0"/>'
        '</cellStyles>'
        '</styleSheet>'
    )
    content_types_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        '<Default Extension="xml" ContentType="application/xml"/>'
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
        '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
        '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
        '</Types>'
    )
    rels_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
        '</Relationships>'
    )
    workbook_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
        'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
        '<bookViews><workbookView xWindow="0" yWindow="0" windowWidth="24000" windowHeight="12000"/></bookViews>'
        '<sheets><sheet name="Students" sheetId="1" r:id="rId1"/></sheets>'
        '</workbook>'
    )
    wb_rels_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>'
        '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'
        '</Relationships>'
    )

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("[Content_Types].xml", content_types_xml)
        zf.writestr("_rels/.rels", rels_xml)
        zf.writestr("xl/workbook.xml", workbook_xml)
        zf.writestr("xl/_rels/workbook.xml.rels", wb_rels_xml)
        zf.writestr("xl/styles.xml", styles_xml)
        zf.writestr("xl/worksheets/sheet1.xml", sheet_xml)
    buf.seek(0)
    return buf


@app.route("/api/erp/students/sample-xlsx", methods=["GET"])
def erp_students_sample_xlsx():
    buf = _build_sample_students_xlsx()
    return send_file(
        buf,
        mimetype="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        as_attachment=True,
        download_name="VBHS_Students_Sample.xlsx",
    )


@app.route("/api/erp/students/import-file", methods=["POST"])
def erp_students_import_file():
    user = verify_erp_token()
    if not user:
        return jsonify({"error": "Unauthorized"}), 401
    if user.get("role") != "principal":
        return jsonify({"error": "Only the Principal can import student records."}), 403

    _ensure_erp_seeded()

    filename = ""
    raw_bytes = b""

    if "file" in request.files and request.files["file"]:
        uploaded = request.files["file"]
        filename = str(uploaded.filename or "").strip()
        raw_bytes = uploaded.read()
    else:
        data = request.get_json(silent=True) or {}
        filename = str(data.get("fileName") or "").strip()
        b64 = str(data.get("base64Data") or "").strip()
        if b64.startswith("data:") and "," in b64:
            b64 = b64.split(",", 1)[1]
        if b64:
            try:
                raw_bytes = base64.b64decode(b64)
            except Exception:
                return jsonify({"error": "Invalid base64 file payload."}), 400

    if not raw_bytes:
        return jsonify({"error": "Please upload a non-empty .xlsx, .xls, or .csv file."}), 400

    lower_name = filename.lower()
    is_zip_xlsx = raw_bytes[:2] == b"PK"
    is_ole_xls = raw_bytes[:4] == b"\xd0\xcf\x11\xe0"

    if is_ole_xls:
        return jsonify({
            "error": "Legacy binary .xls files are not supported. Please save as .xlsx (Excel Workbook) or .csv and upload again."
        }), 400

    try:
        if is_zip_xlsx or lower_name.endswith(".xlsx"):
            rows = _parse_xlsx_bytes(raw_bytes)
        else:
            rows = _parse_csv_bytes(raw_bytes)
    except zipfile.BadZipFile:
        return jsonify({"error": "Could not read Excel workbook. Ensure it is a valid .xlsx or .csv file."}), 400
    except Exception as e:
        return jsonify({"error": f"Failed to parse uploaded file: {e}"}), 400

    if not rows:
        return jsonify({"error": "No student rows found in file. Verify column headers against the sample template."}), 400

    try:
        result = _process_bulk_student_rows(rows, user)
    except RuntimeError as e:
        return jsonify({"error": str(e)}), 500
    _log_audit_event(
        "STUDENT_IMPORT",
        user,
        target=filename or "import-file",
        details={"imported": result.get("imported"), "updated": result.get("updated"), "skipped": result.get("skipped")},
    )
    return _no_store_json(result)


@app.route("/api/erp/students/bulk", methods=["POST"])
def erp_students_bulk():
    user = verify_erp_token()
    if not user:
        return jsonify({"error": "Unauthorized"}), 401

    role = user.get("role")
    if role != "principal":
        return jsonify({"error": "Only the Principal can import student records."}), 403

    _ensure_erp_seeded()
    data = request.get_json(silent=True) or {}
    rows = data.get("students")
    if not isinstance(rows, list) or not rows:
        return jsonify({"error": "Expected a non-empty 'students' list."}), 400

    try:
        result = _process_bulk_student_rows(rows, user)
    except RuntimeError as e:
        return jsonify({"error": str(e)}), 500

    _log_audit_event(
        "STUDENT_IMPORT",
        user,
        target="bulk-csv",
        details={"imported": result.get("imported"), "updated": result.get("updated"), "skipped": result.get("skipped")},
    )
    return _no_store_json(result)


@app.route("/api/erp/students/sync-admissions", methods=["POST"])
def erp_sync_approved_admissions():
    user = verify_erp_token()
    if not user:
        return jsonify({"error": "Unauthorized"}), 401
    if user.get("role") != "principal":
        return jsonify({"error": "Only the Principal can sync admissions."}), 403

    admissions = load_admissions()
    try:
        existing_list = _load_erp_collection("erp_students", ERP_STUDENTS_TMP_FILE)
    except RuntimeError as e:
        return jsonify({"error": str(e)}), 500
    existing_adms = {str(s.get("admissionNo") or "").strip().upper() for s in existing_list}

    synced = 0
    skipped = 0
    to_persist = {}
    now_iso = datetime.datetime.now(datetime.timezone.utc).isoformat().replace("+00:00", "Z")

    for adm in admissions:
        if adm.get("status") != "Approved":
            continue
        adm_no = str(adm.get("referenceCode") or adm.get("id") or "").strip().upper()
        grade = _normalize_erp_grade(adm.get("grade"))
        birth_date = _normalize_dob(adm.get("birthDate"))
        if not adm_no or adm_no in existing_adms or not grade or not birth_date:
            skipped += 1
            continue
        section = _normalize_erp_section(adm.get("section") or "A")
        record = {
            "id": adm_no,
            "admissionNo": adm_no,
            "rollNo": _next_roll_no(existing_list, grade, section),
            "studentName": str(adm.get("studentName") or "").strip(),
            "grade": grade,
            "section": section,
            "stream": "IIT" if is_iit_eligible(grade, section) else "",
            "gender": "Female" if str(adm.get("gender") or "").lower() == "female" else "Male",
            "guardianName": str(adm.get("guardianName") or "").strip(),
            "phone": str(adm.get("phone") or "").strip(),
            "email": str(adm.get("email") or "").strip(),
            "birthDate": birth_date,
            "address": str(adm.get("address") or "").strip(),
            "status": "Active",
            "createdAt": now_iso,
            "updatedAt": now_iso,
        }
        existing_list.append(record)
        existing_adms.add(adm_no)
        to_persist[adm_no] = record
        synced += 1

    if to_persist:
        _batch_save_erp_docs("erp_students", ERP_STUDENTS_TMP_FILE, to_persist)

    _log_audit_event(
        "STUDENT_IMPORT",
        user,
        target="sync-admissions",
        details={"synced": synced, "skipped": skipped},
    )
    return _no_store_json({"success": True, "synced": synced, "skipped": skipped})


# --- ERP Phase 2: Fast Daily Attendance (erp_attendance) ---

_ATTENDANCE_STATUS_MAP = {
    "P": "Present",
    "PRESENT": "Present",
    "A": "Absent",
    "ABSENT": "Absent",
    "L": "Present",
    "LATE": "Present",
}


def _ist_today_str():
    ist_now = datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=5, minutes=30)))
    return ist_now.strftime("%Y-%m-%d")


def _normalize_attendance_date(raw_date):
    val = str(raw_date or "").strip()
    if not val:
        return _ist_today_str()
    try:
        return datetime.datetime.strptime(val, "%Y-%m-%d").strftime("%Y-%m-%d")
    except ValueError:
        return ""


def _normalize_attendance_month(raw_month, fallback_date=None):
    val = str(raw_month or "").strip()
    if not val:
        base = fallback_date or _ist_today_str()
        return base[:7]
    try:
        return datetime.datetime.strptime(val, "%Y-%m").strftime("%Y-%m")
    except ValueError:
        return ""


def _normalize_attendance_status(raw_status):
    return _ATTENDANCE_STATUS_MAP.get(str(raw_status or "").strip().upper(), "")


def _attendance_doc_id(date_str, grade, section):
    return _safe_erp_doc_id(f"{grade}_{section}_{date_str}")


def _is_sunday_date(date_str):
    try:
        return datetime.datetime.strptime(date_str, "%Y-%m-%d").weekday() == 6
    except ValueError:
        return False


def _is_holiday_doc(doc):
    if not isinstance(doc, dict):
        return False
    if doc.get("isHoliday") is True:
        return True
    return str(doc.get("dayType") or "working").strip().lower() == "holiday"


def _resolve_date_day_status(all_attendance, grade, section, date_str):
    class_doc = next(
        (
            d for d in all_attendance
            if d.get("grade") == grade
            and str(d.get("section") or "A").upper() == section
            and d.get("date") == date_str
        ),
        None,
    )
    if class_doc is not None:
        is_hol = _is_holiday_doc(class_doc)
        return {
            "doc": class_doc,
            "alreadyMarked": True,
            "isDefaultSunday": False,
            "dayType": "holiday" if is_hol else "working",
            "isHoliday": is_hol,
            "holidayReason": str(class_doc.get("holidayReason") or ("School Holiday" if is_hol else "")),
            "markedByName": class_doc.get("markedByName", ""),
            "updatedAt": class_doc.get("updatedAt", ""),
        }

    if _is_sunday_date(date_str):
        return {
            "doc": None,
            "alreadyMarked": False,
            "isDefaultSunday": True,
            "dayType": "holiday",
            "isHoliday": True,
            "holidayReason": "Sunday",
            "markedByName": "",
            "updatedAt": "",
        }

    return {
        "doc": None,
        "alreadyMarked": False,
        "isDefaultSunday": False,
        "dayType": "working",
        "isHoliday": False,
        "holidayReason": "",
        "markedByName": "",
        "updatedAt": "",
    }


def _compute_attendance_counts(records_list, holidays_count=0):
    working_days = len(records_list)
    present = sum(1 for st in records_list if st == "Present")
    absent = sum(1 for st in records_list if st == "Absent")
    percentage = round((present / working_days) * 100, 1) if working_days > 0 else 0
    return {
        "workingDays": working_days,
        "present": present,
        "absent": absent,
        "holidays": holidays_count,
        "percentage": percentage,
    }


@app.route("/api/erp/attendance", methods=["GET", "POST"])
def erp_attendance_route():
    user = verify_erp_token()
    if not user:
        return jsonify({"error": "Unauthorized"}), 401

    role = user.get("role")
    if role not in ("principal", "teacher"):
        return jsonify({"error": "Forbidden"}), 403

    _ensure_erp_seeded()

    if request.method == "GET":
        grade, section, access_err = _resolve_grade_section_for_user(
            user, request.args.get("grade"), request.args.get("section")
        )
        if access_err:
            return jsonify(access_err[0]), access_err[1]
        date_str = _normalize_attendance_date(request.args.get("date"))

        if not grade or not section or not date_str:
            return jsonify({"error": "Valid grade, section, and date (YYYY-MM-DD) are required."}), 400

        try:
            all_students = _sort_erp_students([_ai_normalize_student_dict(s) for s in _load_erp_collection("erp_students", ERP_STUDENTS_TMP_FILE)])
            all_attendance = _load_erp_collection("erp_attendance", ERP_ATTENDANCE_TMP_FILE)
        except RuntimeError as e:
            return jsonify({"error": str(e)}), 500

        class_students = [
            s for s in all_students
            if s.get("grade") == grade
            and str(s.get("section") or "A").upper() == section
            and s.get("status", "Active") == "Active"
        ]

        day_info = _resolve_date_day_status(all_attendance, grade, section, date_str)
        target_doc = day_info["doc"] if not day_info["isHoliday"] else None
        target_records = (target_doc.get("records") or {}) if target_doc else {}

        students_out = []
        for stu in class_students:
            adm_no = str(stu.get("admissionNo") or "").strip().upper()
            existing_status = _normalize_attendance_status(target_records.get(adm_no))
            status_val = "Absent" if existing_status == "Absent" else "Present"
            students_out.append({
                "admissionNo": adm_no,
                "rollNo": str(stu.get("rollNo") or ""),
                "studentName": str(stu.get("studentName") or ""),
                "gender": str(stu.get("gender") or "Male"),
                "phone": str(stu.get("phone") or ""),
                "guardianName": str(stu.get("guardianName") or ""),
                "status": status_val,
            })

        return _no_store_json({
            "grade": grade,
            "section": section,
            "date": date_str,
            "dayType": day_info["dayType"],
            "holidayReason": day_info["holidayReason"],
            "isDefaultSunday": day_info["isDefaultSunday"],
            "alreadyMarked": day_info["alreadyMarked"],
            "lockedForTeacher": bool(day_info["alreadyMarked"]),
            "markedByName": day_info["markedByName"],
            "updatedAt": day_info["updatedAt"],
            "schoolPhone": _resolve_school_phone(),
            "students": students_out,
        })

    # POST: Upsert daily attendance roll call OR mark Holiday
    data = request.get_json(silent=True) or {}
    grade, section, access_err = _resolve_grade_section_for_user(
        user, data.get("grade"), data.get("section"), default_grade="", default_section="A"
    )
    if access_err:
        return jsonify(access_err[0]), access_err[1]
    date_str = _normalize_attendance_date(data.get("date"))
    day_type = str(data.get("dayType") or "working").strip().lower()
    if day_type not in ("working", "holiday"):
        return jsonify({"error": "Invalid dayType. Expected 'working' or 'holiday'."}), 400

    if not grade or not section or not date_str:
        return jsonify({"error": "Valid grade, section, and date (YYYY-MM-DD) are required."}), 400

    try:
        existing_attendance = _load_erp_collection("erp_attendance", ERP_ATTENDANCE_TMP_FILE)
    except RuntimeError as e:
        return jsonify({"error": str(e)}), 500

    existing_day_info = _resolve_date_day_status(existing_attendance, grade, section, date_str)
    if role == "teacher" and existing_day_info["alreadyMarked"]:
        return jsonify({
            "error": "Attendance for this date is already submitted and locked. Only the Principal can modify it."
        }), 403

    now_iso = datetime.datetime.now(datetime.timezone.utc).isoformat().replace("+00:00", "Z")

    if day_type == "holiday":
        holiday_reason = str(data.get("holidayReason") or "").strip() or "School Holiday"
        apply_all = bool(data.get("applyAllClasses") or data.get("applyToAllClasses"))

        target_pairs = {(grade, section)}
        if apply_all and role == "principal":
            try:
                all_students = _load_erp_collection("erp_students", ERP_STUDENTS_TMP_FILE)
            except RuntimeError as e:
                return jsonify({"error": str(e)}), 500
            for stu in all_students:
                stu_g = _normalize_erp_grade(stu.get("grade"))
                stu_s = _normalize_erp_section(stu.get("section"))
                if stu_g and stu_s:
                    target_pairs.add((stu_g, stu_s))

        docs_to_save = {}
        for g_item, s_item in target_pairs:
            doc_id = _attendance_doc_id(date_str, g_item, s_item)
            docs_to_save[doc_id] = {
                "id": doc_id,
                "grade": g_item,
                "section": s_item,
                "date": date_str,
                "dayType": "holiday",
                "holidayReason": holiday_reason,
                "records": {},
                "markedBy": user.get("username", ""),
                "markedByName": user.get("name", user.get("username", "")),
                "updatedAt": now_iso,
            }

        try:
            _batch_save_erp_docs("erp_attendance", ERP_ATTENDANCE_TMP_FILE, docs_to_save)
        except RuntimeError as e:
            return jsonify({"error": str(e)}), 500

        _clear_erp_draft(user.get("username"), "attendance", f"{grade}__{section}__{date_str}")
        _log_audit_event(
            "HOLIDAY_SAVE",
            user,
            target=f"{grade} - Sec {section} ({date_str})",
            details={"holidayReason": holiday_reason, "classesUpdated": len(docs_to_save)},
        )
        return _no_store_json({
            "ok": True,
            "dayType": "holiday",
            "holidayReason": holiday_reason,
            "classesUpdated": len(docs_to_save),
        })

    raw_records = data.get("records")
    if not isinstance(raw_records, dict) or not raw_records:
        return jsonify({"error": "records dictionary mapping admissionNo -> status is required."}), 400

    normalized_records = {}
    for adm_key, raw_st in raw_records.items():
        adm_no = str(adm_key or "").strip().upper()
        if raw_st not in ("Present", "Absent"):
            return jsonify({"error": f"Invalid attendance status '{raw_st}'. Expected Present or Absent."}), 400
        if adm_no:
            normalized_records[adm_no] = raw_st

    if not normalized_records:
        return jsonify({"error": "At least one valid attendance record is required."}), 400

    doc_id = _attendance_doc_id(date_str, grade, section)
    attendance_doc = {
        "id": doc_id,
        "grade": grade,
        "section": section,
        "date": date_str,
        "dayType": "working",
        "holidayReason": "",
        "records": normalized_records,
        "markedBy": user.get("username", ""),
        "markedByName": user.get("name", user.get("username", "")),
        "updatedAt": now_iso,
    }
    try:
        _save_erp_doc("erp_attendance", ERP_ATTENDANCE_TMP_FILE, doc_id, attendance_doc)
    except RuntimeError as e:
        return jsonify({"error": str(e)}), 500

    present_count = sum(1 for v in normalized_records.values() if v == "Present")
    absent_count = sum(1 for v in normalized_records.values() if v == "Absent")

    _clear_erp_draft(user.get("username"), "attendance", f"{grade}__{section}__{date_str}")
    _log_audit_event(
        "ATTENDANCE_SAVE",
        user,
        target=f"{grade} - Sec {section} ({date_str})",
        details={"total": len(normalized_records), "present": present_count, "absent": absent_count},
    )
    return _no_store_json({
        "ok": True,
        "dayType": "working",
        "summary": {
            "total": len(normalized_records),
            "present": present_count,
            "absent": absent_count,
        },
    })


@app.route("/api/erp/attendance/summary", methods=["GET"])
def erp_attendance_summary_route():
    user = verify_erp_token()
    if not user:
        return jsonify({"error": "Unauthorized"}), 401

    role = user.get("role")
    if role not in ("principal", "teacher"):
        return jsonify({"error": "Forbidden"}), 403

    _ensure_erp_seeded()

    grade, section, access_err = _resolve_grade_section_for_user(
        user, request.args.get("grade"), request.args.get("section")
    )
    if access_err:
        return jsonify(access_err[0]), access_err[1]
    raw_month = str(request.args.get("month") or "").strip()

    if not grade or not section:
        return jsonify({"error": "Valid grade and section are required."}), 400

    if raw_month.lower() == "all":
        month_str = "all"
    else:
        month_str = _normalize_attendance_month(raw_month)
        if not month_str:
            return jsonify({"error": "Invalid month format. Expected YYYY-MM or 'all'."}), 400

    try:
        all_students = _sort_erp_students([_ai_normalize_student_dict(s) for s in _load_erp_collection("erp_students", ERP_STUDENTS_TMP_FILE)])
        all_attendance = _load_erp_collection("erp_attendance", ERP_ATTENDANCE_TMP_FILE)
    except RuntimeError as e:
        return jsonify({"error": str(e)}), 500

    class_students = [
        s for s in all_students
        if s.get("grade") == grade
        and str(s.get("section") or "A").upper() == section
        and s.get("status", "Active") == "Active"
    ]

    class_docs = [
        d for d in all_attendance
        if d.get("grade") == grade
        and str(d.get("section") or "A").upper() == section
        and (month_str == "all" or str(d.get("date") or "").startswith(month_str))
    ]
    working_docs = [doc for doc in class_docs if not _is_holiday_doc(doc)]
    holiday_docs = [doc for doc in class_docs if _is_holiday_doc(doc)]

    students_summary = []
    for stu in class_students:
        adm_no = str(stu.get("admissionNo") or "").strip().upper()
        statuses = []
        for doc in working_docs:
            st = _normalize_attendance_status((doc.get("records") or {}).get(adm_no))
            if st:
                statuses.append(st)
        stats = _compute_attendance_counts(statuses, holidays_count=len(holiday_docs))
        students_summary.append({
            "admissionNo": adm_no,
            "rollNo": str(stu.get("rollNo") or ""),
            "studentName": str(stu.get("studentName") or ""),
            **stats,
        })

    return _no_store_json({
        "grade": grade,
        "section": section,
        "month": month_str,
        "workingDays": len(working_docs),
        "holidaysCount": len(holiday_docs),
        "students": students_summary,
    })


@app.route("/api/erp/attendance/student/<path:admission_no>", methods=["GET"])
def erp_student_attendance_route(admission_no):
    user = verify_erp_token()
    if not user:
        return jsonify({"error": "Unauthorized"}), 401

    _ensure_erp_seeded()
    role = user.get("role")
    target_adm = str(admission_no or "").strip().upper()
    if not target_adm:
        return jsonify({"error": "admissionNo is required."}), 400

    if role == "parent":
        if _normalize_admission_no_token(target_adm) != _normalize_admission_no_token(user.get("admissionNo")):
            return jsonify({"error": "Forbidden"}), 403
    elif role not in ("principal", "teacher"):
        return jsonify({"error": "Forbidden"}), 403

    try:
        students = _load_erp_collection("erp_students", ERP_STUDENTS_TMP_FILE)
        all_attendance = _load_erp_collection("erp_attendance", ERP_ATTENDANCE_TMP_FILE)
    except RuntimeError as e:
        return jsonify({"error": str(e)}), 500

    student = _find_student_by_admission_no(students, target_adm)
    if not student:
        return jsonify({"error": "Student record not found."}), 404
    if role == "teacher":
        access_err = _check_teacher_class_access(user, student.get("grade"), student.get("section"))
        if access_err:
            return jsonify(access_err[0]), access_err[1]
    target_adm = str(student.get("admissionNo") or target_adm).strip().upper()

    month_str = _normalize_attendance_month(request.args.get("month"))
    if not month_str:
        return jsonify({"error": "Invalid month format. Expected YYYY-MM."}), 400

    stu_grade = student.get("grade", "")
    stu_section = str(student.get("section") or "A").upper()

    docs_by_date = {}
    for doc in all_attendance:
        date_val = str(doc.get("date") or "").strip()
        if not date_val:
            continue
        recs = doc.get("records") or {}
        same_class = doc.get("grade") == stu_grade and str(doc.get("section") or "A").upper() == stu_section
        if same_class or target_adm in recs:
            docs_by_date[date_val] = doc

    all_logs = []
    working_statuses = []
    holiday_dates = set()
    month_working_statuses = []
    month_holiday_dates = set()

    for date_val in sorted(docs_by_date.keys(), reverse=True):
        doc = docs_by_date[date_val]
        if _is_holiday_doc(doc):
            reason = str(doc.get("holidayReason") or "Holiday")
            holiday_dates.add(date_val)
            if date_val.startswith(month_str):
                month_holiday_dates.add(date_val)
            all_logs.append({"date": date_val, "status": "Holiday", "holidayReason": reason})
            continue

        st = _normalize_attendance_status((doc.get("records") or {}).get(target_adm))
        if st:
            working_statuses.append(st)
            if date_val.startswith(month_str):
                month_working_statuses.append(st)
            all_logs.append({"date": date_val, "status": st})

    academic_stats = _compute_attendance_counts(working_statuses, holidays_count=len(holiday_dates))
    month_stats = _compute_attendance_counts(month_working_statuses, holidays_count=len(month_holiday_dates))

    today_ist = _ist_today_str()
    today_info = _resolve_date_day_status(all_attendance, stu_grade, stu_section, today_ist)
    if today_info["isHoliday"]:
        today_status = "Holiday"
        today_holiday_reason = today_info["holidayReason"]
    elif today_info["doc"] is not None:
        today_st = _normalize_attendance_status((today_info["doc"].get("records") or {}).get(target_adm))
        today_status = today_st or "Pending"
        today_holiday_reason = ""
    else:
        today_status = "Pending"
        today_holiday_reason = ""

    return _no_store_json({
        "academicYear": academic_stats,
        "month": {
            "month": month_str,
            **month_stats,
        },
        "todayStatus": today_status,
        "todayHolidayReason": today_holiday_reason,
        "todayDate": today_ist,
        "recentLogs": all_logs[:30],
    })


# --- ERP Phase 3A: Fee Ledger & Printable Digital Receipts (erp_fees) ---

def _build_student_fee_view(student, fee_doc=None):
    adm_no = str(student.get("admissionNo") or "").strip().upper()
    grade = str(student.get("grade") or "")
    section = str(student.get("section") or "A")
    is_iit = is_iit_eligible(grade, section)
    doc = dict(fee_doc or {})
    try:
        total_fee = round(max(0.0, float(doc.get("totalFee") or 0)), 2)
    except (TypeError, ValueError):
        total_fee = 0.0
    try:
        raw_iit_fee = round(max(0.0, float(doc.get("iitFee") or 0)), 2)
    except (TypeError, ValueError):
        raw_iit_fee = 0.0
    effective_iit_fee = raw_iit_fee if is_iit else 0.0
    try:
        concession = round(max(0.0, float(doc.get("concession") or 0)), 2)
    except (TypeError, ValueError):
        concession = 0.0

    raw_payments = doc.get("payments")
    payments = []
    if isinstance(raw_payments, list):
        for p in raw_payments:
            if isinstance(p, dict):
                payments.append(p)
    payments.sort(
        key=lambda p: (str(p.get("date") or p.get("paymentDate") or ""), str(p.get("recordedAt") or "")),
        reverse=True,
    )

    gross_total = round(total_fee + effective_iit_fee, 2)
    net_fee = round(max(0.0, gross_total - concession), 2)
    paid_amount = round(sum(float(p.get("amount") or 0) for p in payments), 2)
    balance_due = round(max(0.0, net_fee - paid_amount), 2)

    iit_paid = round(
        sum(
            float(p.get("amount") or 0)
            for p in payments
            if str(p.get("feeHead") or "").strip() == "IIT Fee"
        ),
        2,
    )
    regular_paid = round(max(0.0, paid_amount - iit_paid), 2)
    regular_net = round(max(0.0, total_fee - concession), 2)
    leftover_concession = round(max(0.0, concession - total_fee), 2)
    iit_net = round(max(0.0, effective_iit_fee - leftover_concession), 2)
    regular_balance_due = round(max(0.0, regular_net - regular_paid), 2)
    iit_balance_due = round(max(0.0, iit_net - iit_paid), 2)

    return {
        "admissionNo": adm_no,
        "rollNo": str(student.get("rollNo") or ""),
        "studentName": str(student.get("studentName") or ""),
        "grade": grade,
        "section": section,
        "guardianName": str(student.get("guardianName") or ""),
        "isIit": is_iit,
        "totalFee": total_fee,
        "iitFee": effective_iit_fee,
        "concession": concession,
        "grossTotal": gross_total,
        "netFee": net_fee,
        "paidAmount": paid_amount,
        "balanceDue": balance_due,
        "iitPaid": iit_paid,
        "iitBalanceDue": iit_balance_due,
        "regularPaid": regular_paid,
        "regularBalanceDue": regular_balance_due,
        "payments": payments,
        "updatedAt": str(doc.get("updatedAt") or ""),
    }


def _generate_receipt_no(existing_fees_docs):
    max_seq = 1000
    for doc in existing_fees_docs:
        for p in doc.get("payments") or []:
            rcp = str(p.get("receiptNo") or "")
            m = re.match(r"^VBHS-RCP-\d{4}-(\d+)$", rcp)
            if m:
                max_seq = max(max_seq, int(m.group(1)))
    year_str = _ist_today_str()[:4]
    return f"VBHS-RCP-{year_str}-{max_seq + 1:04d}"


@app.route("/api/erp/fees", methods=["GET"])
def erp_fees_collection_route():
    user = verify_erp_token()
    if not user:
        return jsonify({"error": "Unauthorized"}), 401

    role = user.get("role")
    if role not in ("principal", "teacher"):
        return jsonify({"error": "Forbidden"}), 403

    _ensure_erp_seeded()
    try:
        students = _sort_erp_students(_load_erp_collection("erp_students", ERP_STUDENTS_TMP_FILE))
        fee_docs = _load_erp_collection("erp_fees", ERP_FEES_TMP_FILE)
    except RuntimeError as e:
        return jsonify({"error": str(e)}), 500

    fee_by_adm = {
        _normalize_admission_no_token(d.get("admissionNo") or d.get("id")): d
        for d in fee_docs
    }

    raw_grade = str(request.args.get("grade") or "").strip()
    grade_filter = (_normalize_erp_grade(raw_grade) or raw_grade) if (raw_grade and raw_grade.lower() != "all") else ""
    raw_section = str(request.args.get("section") or "").strip().upper()
    section_filter = _normalize_erp_section(raw_section) if (raw_section and raw_section != "ALL") else ""
    q = str(request.args.get("q") or "").strip().lower()

    if role == "teacher":
        t_grade = str(user.get("assignedGrade") or "").strip()
        t_section = str(user.get("assignedSection") or "").strip().upper()
        has_req_grade = bool(grade_filter and grade_filter.lower() != "all")
        has_req_section = bool(section_filter and section_filter.upper() != "ALL")
        req_grade = grade_filter if has_req_grade else ("" if t_grade.upper() == "ALL" else t_grade)
        req_section = section_filter if has_req_section else ("" if t_section == "ALL" else t_section)
        access_err = _check_teacher_class_access(
            user,
            req_grade or ("Class 9" if t_grade.upper() == "ALL" else t_grade),
            req_section or ("A" if t_section == "ALL" else t_section),
        )
        if access_err:
            return jsonify(access_err[0]), access_err[1]
        grade_filter = req_grade
        section_filter = req_section

    student_ledgers = []
    total_expected = 0.0
    total_collected = 0.0
    total_pending = 0.0

    for stu in students:
        if stu.get("status", "Active") != "Active":
            continue
        if role == "teacher" and _check_teacher_class_access(user, stu.get("grade"), stu.get("section")):
            continue
        if grade_filter and stu.get("grade") != grade_filter:
            continue
        if section_filter and str(stu.get("section") or "A").upper() != section_filter:
            continue

        adm_token = _normalize_admission_no_token(stu.get("admissionNo"))
        view = _build_student_fee_view(stu, fee_by_adm.get(adm_token))

        if q:
            hay = f"{view['admissionNo']} {view['studentName']} {view['grade']}".lower()
            if q not in hay:
                continue

        total_expected += view["netFee"]
        total_collected += view["paidAmount"]
        total_pending += view["balanceDue"]
        student_ledgers.append(view)

    return _no_store_json({
        "students": student_ledgers,
        "totals": {
            "totalExpected": round(total_expected, 2),
            "totalCollected": round(total_collected, 2),
            "totalPending": round(total_pending, 2),
        },
    })


@app.route("/api/erp/fees/structure", methods=["POST"])
def erp_fees_structure_route():
    user = verify_erp_token()
    if not user:
        return jsonify({"error": "Unauthorized"}), 401
    if user.get("role") != "principal":
        return jsonify({"error": "Only Principal / Admin can configure fee structures."}), 403

    data = request.get_json(silent=True) or {}
    try:
        total_fee = round(float(data.get("totalFee") if data.get("totalFee") is not None else 0), 2)
        iit_fee = round(float(data.get("iitFee") if data.get("iitFee") is not None else 0), 2)
        concession = round(float(data.get("concession") if data.get("concession") is not None else 0), 2)
        if total_fee < 0 or iit_fee < 0 or concession < 0:
            raise ValueError
    except (TypeError, ValueError):
        return jsonify({"error": "totalFee, iitFee, and concession must be non-negative numbers."}), 400

    try:
        students = _load_erp_collection("erp_students", ERP_STUDENTS_TMP_FILE)
        fee_docs = _load_erp_collection("erp_fees", ERP_FEES_TMP_FILE)
    except RuntimeError as e:
        return jsonify({"error": str(e)}), 500

    fee_by_adm = {
        _normalize_admission_no_token(d.get("admissionNo") or d.get("id")): d
        for d in fee_docs
    }

    apply_to_class = bool(data.get("applyToClass"))
    target_students = []

    if apply_to_class:
        grade = _normalize_erp_grade(data.get("grade"))
        raw_section = str(data.get("section") or "").strip().upper()
        section = _normalize_erp_section(raw_section) if (raw_section and raw_section != "ALL") else "ALL"
        if not grade:
            return jsonify({"error": "Valid grade is required when applying fee to a class."}), 400
        for stu in students:
            if stu.get("status", "Active") != "Active" or stu.get("grade") != grade:
                continue
            if section != "ALL" and str(stu.get("section") or "A").upper() != section:
                continue
            target_students.append(stu)
    else:
        adm_input = str(data.get("admissionNo") or "").strip()
        if not adm_input:
            return jsonify({"error": "admissionNo is required."}), 400
        stu = _find_student_by_admission_no(students, adm_input)
        if not stu:
            return jsonify({"error": "Student record not found."}), 404
        target_students.append(stu)

    now_iso = datetime.datetime.now(datetime.timezone.utc).isoformat().replace("+00:00", "Z")
    to_save = {}
    for stu in target_students:
        adm_no = str(stu.get("admissionNo") or "").strip().upper()
        stu_grade = str(stu.get("grade") or "")
        stu_section = str(stu.get("section") or "A")
        doc_id = _safe_student_doc_id(adm_no)
        existing = dict(fee_by_adm.get(_normalize_admission_no_token(adm_no)) or {})
        doc = {
            "id": doc_id,
            "admissionNo": adm_no,
            "studentName": str(stu.get("studentName") or ""),
            "grade": stu_grade,
            "section": stu_section,
            "totalFee": total_fee,
            "iitFee": iit_fee if is_iit_eligible(stu_grade, stu_section) else 0.0,
            "concession": concession,
            "payments": list(existing.get("payments") or []),
            "updatedAt": now_iso,
        }
        to_save[doc_id] = doc

    if to_save:
        try:
            _batch_save_erp_docs("erp_fees", ERP_FEES_TMP_FILE, to_save)
        except RuntimeError as e:
            return jsonify({"error": str(e)}), 500
        _log_audit_event(
            "FEE_STRUCTURE_UPDATE",
            user,
            target=f"{data.get('grade', '')} {data.get('section', '')}".strip() if apply_to_class else str(data.get("admissionNo") or ""),
            details={
                "applyToClass": apply_to_class,
                "updatedCount": len(to_save),
                "totalFee": total_fee,
                "iitFee": iit_fee,
                "concession": concession,
            },
        )

    return _no_store_json({"ok": True, "updatedCount": len(to_save)})


@app.route("/api/erp/fees/payment", methods=["POST"])
def erp_fees_payment_route():
    user = verify_erp_token()
    if not user:
        return jsonify({"error": "Unauthorized"}), 401
    if user.get("role") != "principal":
        return jsonify({"error": "Only the Principal can collect fees."}), 403

    data = request.get_json(silent=True) or {}
    adm_input = str(data.get("admissionNo") or "").strip()
    if not adm_input:
        return jsonify({"error": "admissionNo is required."}), 400

    try:
        amount = round(float(data.get("amount") or 0), 2)
        if amount <= 0:
            raise ValueError
    except (TypeError, ValueError):
        return jsonify({"error": "Payment amount must be greater than 0."}), 400

    pay_date = _normalize_attendance_date(data.get("date"))
    if not pay_date:
        return jsonify({"error": "Valid payment date (YYYY-MM-DD) is required."}), 400

    fee_head = str(data.get("feeHead") or "Tuition Fee").strip() or "Tuition Fee"
    payment_mode = str(data.get("paymentMode") or "Cash").strip() or "Cash"
    remarks = str(data.get("remarks") or "").strip()

    try:
        students = _load_erp_collection("erp_students", ERP_STUDENTS_TMP_FILE)
        fee_docs = _load_erp_collection("erp_fees", ERP_FEES_TMP_FILE)
    except RuntimeError as e:
        return jsonify({"error": str(e)}), 500

    student = _find_student_by_admission_no(students, adm_input)
    if not student:
        return jsonify({"error": "Student record not found."}), 404

    stu_is_iit = is_iit_eligible(student.get("grade"), student.get("section"))
    if fee_head == "IIT Fee" and not stu_is_iit:
        return jsonify({"error": "IIT Fee is only applicable for Class 6 to Class 9 Section D."}), 400

    adm_no = str(student.get("admissionNo") or "").strip().upper()
    adm_token = _normalize_admission_no_token(adm_no)
    existing = dict(
        next(
            (d for d in fee_docs if _normalize_admission_no_token(d.get("admissionNo") or d.get("id")) == adm_token),
            {},
        )
    )

    now_iso = datetime.datetime.now(datetime.timezone.utc).isoformat().replace("+00:00", "Z")
    receipt_no = _generate_receipt_no(fee_docs)
    payment = {
        "receiptNo": receipt_no,
        "date": pay_date,
        "amount": amount,
        "feeHead": fee_head,
        "paymentMode": payment_mode,
        "remarks": remarks,
        "recordedBy": user.get("username", ""),
        "recordedAt": now_iso,
    }

    payments = list(existing.get("payments") or [])
    payments.insert(0, payment)
    doc_id = _safe_student_doc_id(adm_no)
    doc = {
        "id": doc_id,
        "admissionNo": adm_no,
        "studentName": str(student.get("studentName") or ""),
        "grade": str(student.get("grade") or ""),
        "section": str(student.get("section") or "A"),
        "totalFee": float(existing.get("totalFee") or 0),
        "iitFee": round(max(0.0, float(existing.get("iitFee") or 0)), 2) if stu_is_iit else 0.0,
        "concession": float(existing.get("concession") or 0),
        "payments": payments,
        "updatedAt": now_iso,
    }

    try:
        saved_doc = _save_erp_doc("erp_fees", ERP_FEES_TMP_FILE, doc_id, doc)
    except RuntimeError as e:
        return jsonify({"error": str(e)}), 500

    ledger = _build_student_fee_view(student, saved_doc)
    _log_audit_event(
        "FEE_COLLECT",
        user,
        target=adm_no,
        details={
            "receiptNo": receipt_no,
            "amount": amount,
            "feeHead": fee_head,
            "paymentMode": payment_mode,
            "date": pay_date,
        },
    )
    return _no_store_json({"ok": True, "payment": payment, "ledger": ledger}, status=201)


@app.route("/api/erp/fees/payment/<path:admission_no>/<receipt_no>", methods=["PUT", "DELETE"])
def erp_fees_payment_item_route(admission_no, receipt_no):
    user = verify_erp_token()
    if not user:
        return jsonify({"error": "Unauthorized"}), 401
    if user.get("role") != "principal":
        return jsonify({"error": "Only Principal / Admin can edit or delete fee receipts."}), 403

    try:
        students = _load_erp_collection("erp_students", ERP_STUDENTS_TMP_FILE)
        fee_docs = _load_erp_collection("erp_fees", ERP_FEES_TMP_FILE)
    except RuntimeError as e:
        return jsonify({"error": str(e)}), 500

    student = _find_student_by_admission_no(students, admission_no)
    if not student:
        return jsonify({"error": "Student record not found."}), 404

    adm_no = str(student.get("admissionNo") or "").strip().upper()
    adm_norm = _normalize_adm(adm_no)
    adm_token = _normalize_admission_no_token(adm_no)
    existing = next(
        (
            d for d in fee_docs
            if _normalize_adm(d.get("admissionNo") or d.get("id")) == adm_norm
            or _normalize_admission_no_token(d.get("admissionNo") or d.get("id")) == adm_token
        ),
        None,
    )
    if not existing:
        return jsonify({"error": "Fee ledger not found for student."}), 404

    target_rcp = str(receipt_no or "").strip().upper()
    payments = [dict(p) for p in (existing.get("payments") or []) if isinstance(p, dict)]
    match_idx = next(
        (
            i for i, p in enumerate(payments)
            if str(p.get("receiptNo") or "").strip().upper() == target_rcp
        ),
        None,
    )
    if match_idx is None:
        return jsonify({"error": "Fee receipt not found."}), 404

    now_iso = datetime.datetime.now(datetime.timezone.utc).isoformat().replace("+00:00", "Z")
    updated_payment = None

    if request.method == "DELETE":
        payments.pop(match_idx)
    else:
        data = request.get_json(silent=True) or {}
        current_pay = payments[match_idx]

        raw_amount = data.get("amount") if "amount" in data else current_pay.get("amount")
        try:
            amount = round(float(raw_amount or 0), 2)
            if amount <= 0:
                raise ValueError
        except (TypeError, ValueError):
            return jsonify({"error": "Payment amount must be greater than 0."}), 400

        raw_date = data.get("date") if "date" in data else current_pay.get("date")
        pay_date = _normalize_attendance_date(raw_date)
        if not pay_date:
            return jsonify({"error": "Valid payment date (YYYY-MM-DD) is required."}), 400

        fee_head = (
            str(data.get("feeHead") if "feeHead" in data else current_pay.get("feeHead") or "Tuition Fee").strip()
            or "Tuition Fee"
        )
        if fee_head == "IIT Fee" and not is_iit_eligible(student.get("grade"), student.get("section")):
            return jsonify({"error": "IIT Fee is only applicable for Class 6 to Class 9 Section D."}), 400
        payment_mode = (
            str(data.get("paymentMode") if "paymentMode" in data else current_pay.get("paymentMode") or "Cash").strip()
            or "Cash"
        )
        remarks = str(data.get("remarks") if "remarks" in data else current_pay.get("remarks") or "").strip()

        updated_payment = {
            **current_pay,
            "receiptNo": current_pay.get("receiptNo") or target_rcp,
            "amount": amount,
            "feeHead": fee_head,
            "paymentMode": payment_mode,
            "date": pay_date,
            "remarks": remarks,
            "updatedBy": user.get("username", ""),
            "updatedAt": now_iso,
        }
        payments[match_idx] = updated_payment

    stu_is_iit = is_iit_eligible(student.get("grade"), student.get("section"))
    doc_id = str(existing.get("id") or _safe_student_doc_id(adm_no))
    doc = {
        "id": doc_id,
        "admissionNo": adm_no,
        "studentName": str(student.get("studentName") or existing.get("studentName") or ""),
        "grade": str(student.get("grade") or existing.get("grade") or ""),
        "section": str(student.get("section") or existing.get("section") or "A"),
        "totalFee": float(existing.get("totalFee") or 0),
        "iitFee": round(max(0.0, float(existing.get("iitFee") or 0)), 2) if stu_is_iit else 0.0,
        "concession": float(existing.get("concession") or 0),
        "payments": payments,
        "updatedAt": now_iso,
    }

    try:
        saved_doc = _save_erp_doc("erp_fees", ERP_FEES_TMP_FILE, doc_id, doc)
    except RuntimeError as e:
        return jsonify({"error": str(e)}), 500

    ledger = _build_student_fee_view(student, saved_doc)
    _log_audit_event(
        "FEE_RECEIPT_DELETE" if request.method == "DELETE" else "FEE_RECEIPT_EDIT",
        user,
        target=f"{adm_no}/{target_rcp}",
        details=updated_payment if updated_payment is not None else {"receiptNo": target_rcp},
    )
    payload = {"ok": True, "ledger": ledger}
    if updated_payment is not None:
        payload["payment"] = updated_payment
    return _no_store_json(payload)


@app.route("/api/erp/fees/student/<path:admission_no>", methods=["GET"])
def erp_student_fee_route(admission_no):
    user = verify_erp_token()
    if not user:
        return jsonify({"error": "Unauthorized"}), 401

    _ensure_erp_seeded()
    role = user.get("role")
    if role == "parent":
        if (
            _normalize_adm(admission_no) != _normalize_adm(user.get("admissionNo"))
            and _normalize_admission_no_token(admission_no) != _normalize_admission_no_token(user.get("admissionNo"))
        ):
            return jsonify({"error": "Forbidden"}), 403
    elif role not in ("principal", "teacher"):
        return jsonify({"error": "Forbidden"}), 403

    try:
        students = _load_erp_collection("erp_students", ERP_STUDENTS_TMP_FILE)
        fee_docs = _load_erp_collection("erp_fees", ERP_FEES_TMP_FILE)
    except RuntimeError as e:
        return jsonify({"error": str(e)}), 500

    student = _find_student_by_admission_no(students, admission_no)
    if not student:
        return jsonify({"error": "Student record not found."}), 404

    if role == "teacher":
        access_err = _check_teacher_class_access(user, student.get("grade"), student.get("section"))
        if access_err:
            return jsonify(access_err[0]), access_err[1]

    adm_token = _normalize_admission_no_token(student.get("admissionNo"))
    existing = next(
        (d for d in fee_docs if _normalize_admission_no_token(d.get("admissionNo") or d.get("id")) == adm_token),
        None,
    )
    view = _build_student_fee_view(student, existing)
    return _no_store_json({
        "student": {
            "admissionNo": view["admissionNo"],
            "studentName": view["studentName"],
            "grade": view["grade"],
            "section": view["section"],
            "rollNo": view["rollNo"],
            "guardianName": view["guardianName"],
            "isIit": view["isIit"],
        },
        "isIit": view["isIit"],
        "totalFee": view["totalFee"],
        "iitFee": view["iitFee"],
        "concession": view["concession"],
        "grossTotal": view["grossTotal"],
        "netFee": view["netFee"],
        "paidAmount": view["paidAmount"],
        "balanceDue": view["balanceDue"],
        "iitPaid": view["iitPaid"],
        "iitBalanceDue": view["iitBalanceDue"],
        "regularPaid": view["regularPaid"],
        "regularBalanceDue": view["regularBalanceDue"],
        "payments": view["payments"],
    })


# --- ERP Phase 3B: LEAP-Style Exam Marks & Generated Student Progress Card (erp_exams) ---

DEFAULT_EXAM_NAMES = ["FA-1", "FA-2", "SA-1", "FA-3", "FA-4", "SA-2"]
BASE_EXAM_SUBJECTS = [
    "Telugu",
    "Hindi",
    "English",
    "Mathematics",
    "Physics",
    "Biology",
    "Social Studies",
    "Computer",
]
SMALL_SA_SUBJECTS = ("Physics", "Biology")


def _calculate_grade(percentage):
    if percentage >= 91:
        return "A1"
    if percentage >= 81:
        return "A2"
    if percentage >= 71:
        return "B1"
    if percentage >= 61:
        return "B2"
    if percentage >= 51:
        return "C1"
    if percentage >= 41:
        return "C2"
    if percentage >= 35:
        return "D"
    return "E"


def _canonical_subject_name(raw_subject):
    cleaned = str(raw_subject or "").strip()
    lower_map = {s.lower(): s for s in BASE_EXAM_SUBJECTS}
    lower_map["iit"] = "IIT"
    return lower_map.get(cleaned.lower(), cleaned)


def _get_subject_scheme(exam_name, grade, section, subject):
    norm_grade = _normalize_erp_grade(grade) or str(grade or "").strip()
    norm_section = _normalize_erp_section(section)
    canon_subject = _canonical_subject_name(subject)
    is_fa = str(exam_name or "").strip().upper().startswith("FA")

    if canon_subject == "IIT":
        eligible = is_iit_eligible(norm_grade, norm_section)
        return {
            "eligible": eligible,
            "subject": "IIT",
            "examMax": 75.0,
            "internalMax": 0.0,
            "totalMax": 75.0,
            "hasInternals": False,
            "error": "" if eligible else "IIT is only applicable for Class 6 to Class 9 Section D.",
        }

    if canon_subject not in BASE_EXAM_SUBJECTS:
        return {
            "eligible": False,
            "subject": canon_subject,
            "examMax": 0.0,
            "internalMax": 0.0,
            "totalMax": 0.0,
            "hasInternals": False,
            "error": f"Unsupported subject: {canon_subject}.",
        }

    if is_fa:
        return {
            "eligible": True,
            "subject": canon_subject,
            "examMax": 25.0,
            "internalMax": 0.0,
            "totalMax": 25.0,
            "hasInternals": False,
            "error": "",
        }

    if canon_subject in SMALL_SA_SUBJECTS:
        return {
            "eligible": True,
            "subject": canon_subject,
            "examMax": 40.0,
            "internalMax": 10.0,
            "totalMax": 50.0,
            "hasInternals": True,
            "error": "",
        }

    return {
        "eligible": True,
        "subject": canon_subject,
        "examMax": 80.0,
        "internalMax": 20.0,
        "totalMax": 100.0,
        "hasInternals": True,
        "error": "",
    }


def _extract_subject_scores(raw_entry, scheme):
    if not isinstance(raw_entry, dict):
        return None, None, None, False
    absent = bool(raw_entry.get("absent"))
    if absent:
        return None, None, None, True

    has_internals = bool(scheme.get("hasInternals"))
    exam_max = float(scheme.get("examMax") or 0)
    internal_max = float(scheme.get("internalMax") or 0)

    raw_exam = raw_entry.get("examScore")
    raw_int = raw_entry.get("internalScore")
    raw_score = raw_entry.get("score")

    if raw_exam is not None:
        exam_score = round(float(raw_exam), 1)
        internal_score = round(float(raw_int if raw_int is not None else 0.0), 1)
        total_score = round(exam_score + internal_score, 1)
        return exam_score, internal_score, total_score, False

    if raw_score is not None:
        total_score = round(float(raw_score), 1)
        if has_internals:
            exam_score = round(min(total_score, exam_max), 1)
            internal_score = round(min(internal_max, max(0.0, total_score - exam_score)), 1)
            return exam_score, internal_score, total_score, False
        return total_score, 0.0, total_score, False

    return None, None, None, False


def _exam_doc_id(exam_name, grade, section, subject):
    return _safe_erp_doc_id(f"{exam_name}_{grade}_{section}_{subject}")


def _get_eligible_subjects_for_class_section(grade, section):
    subjects = list(BASE_EXAM_SUBJECTS)
    if is_iit_eligible(grade, section):
        subjects.append("IIT")
    return subjects


def _canonical_exam_name(raw_exam):
    cleaned = str(raw_exam or "").strip()
    if not cleaned:
        return ""
    for candidate in DEFAULT_EXAM_NAMES:
        if candidate.lower() == cleaned.lower():
            return candidate
    return cleaned


def _validate_mark_range(label, val, max_val):
    if val < 0:
        return f"{label} cannot be less than 0."
    if val > max_val:
        max_str = str(int(max_val)) if float(max_val).is_integer() else str(max_val)
        return f"{label} cannot exceed {max_str}."
    return None


@app.route("/api/erp/exams/marks", methods=["GET", "POST"])
def erp_exams_marks_route():
    user = verify_erp_token()
    if not user:
        return jsonify({"error": "Unauthorized"}), 401

    role = user.get("role")
    if role not in ("principal", "teacher"):
        return jsonify({"error": "Forbidden"}), 403

    _ensure_erp_seeded()

    if request.method == "GET":
        exam_name = str(request.args.get("examName") or "FA-1").strip() or "FA-1"
        grade, section, access_err = _resolve_grade_section_for_user(
            user, request.args.get("grade"), request.args.get("section")
        )
        if access_err:
            return jsonify(access_err[0]), access_err[1]
        raw_subject = str(request.args.get("subject") or "Mathematics").strip() or "Mathematics"

        if not grade or not section:
            return jsonify({"error": "Valid grade and section are required."}), 400

        scheme = _get_subject_scheme(exam_name, grade, section, raw_subject)
        if not scheme["eligible"]:
            return jsonify({"error": scheme["error"]}), 400

        subject = scheme["subject"]

        try:
            all_students = _sort_erp_students([_ai_normalize_student_dict(s) for s in _load_erp_collection("erp_students", ERP_STUDENTS_TMP_FILE)])
            all_exams = _load_erp_collection("erp_exams", ERP_EXAMS_TMP_FILE)
        except RuntimeError as e:
            return jsonify({"error": str(e)}), 500

        class_students = [
            s for s in all_students
            if s.get("grade") == grade
            and str(s.get("section") or "A").upper() == section
            and s.get("status", "Active") == "Active"
        ]

        target_doc = next(
            (
                d for d in all_exams
                if str(d.get("examName") or "").strip().lower() == exam_name.lower()
                and d.get("grade") == grade
                and str(d.get("section") or "A").upper() == section
                and str(d.get("subject") or "").strip().lower() == subject.lower()
            ),
            None,
        )

        marks_map = (target_doc or {}).get("marks") or {}
        students_out = []
        for stu in class_students:
            adm_no = str(stu.get("admissionNo") or "").strip().upper()
            raw_entry = marks_map.get(adm_no)
            exam_score, internal_score, total_score, absent = _extract_subject_scores(raw_entry, scheme)

            students_out.append({
                "admissionNo": adm_no,
                "rollNo": str(stu.get("rollNo") or ""),
                "studentName": str(stu.get("studentName") or ""),
                "examScore": exam_score,
                "internalScore": internal_score,
                "score": total_score,
                "absent": absent,
            })

        return _no_store_json({
            "examName": exam_name,
            "grade": grade,
            "section": section,
            "subject": subject,
            "examMax": scheme["examMax"],
            "internalMax": scheme["internalMax"],
            "maxMarks": scheme["totalMax"],
            "hasInternals": scheme["hasInternals"],
            "alreadyEntered": bool(target_doc),
            "enteredByName": (target_doc or {}).get("enteredByName", ""),
            "updatedAt": (target_doc or {}).get("updatedAt", ""),
            "students": students_out,
        })

    # POST: Save marks for (examName, grade, section, subject)
    data = request.get_json(silent=True) or {}
    exam_name = str(data.get("examName") or "").strip()
    grade, section, access_err = _resolve_grade_section_for_user(
        user, data.get("grade"), data.get("section"), default_grade="", default_section="A"
    )
    if access_err:
        return jsonify(access_err[0]), access_err[1]
    raw_subject = str(data.get("subject") or "").strip()

    if not exam_name or not grade or not section or not raw_subject:
        return jsonify({"error": "examName, grade, section, and subject are required."}), 400

    scheme = _get_subject_scheme(exam_name, grade, section, raw_subject)
    if not scheme["eligible"]:
        return jsonify({"error": scheme["error"]}), 400

    subject = scheme["subject"]
    exam_max = scheme["examMax"]
    internal_max = scheme["internalMax"]
    total_max = scheme["totalMax"]
    has_internals = scheme["hasInternals"]

    raw_entries = data.get("entries")
    if isinstance(raw_entries, dict):
        entries_iter = [
            {"admissionNo": k, **(v if isinstance(v, dict) else {})}
            for k, v in raw_entries.items()
        ]
    elif isinstance(raw_entries, list):
        entries_iter = raw_entries
    else:
        return jsonify({"error": "entries list is required."}), 400

    normalized_marks = {}
    for item in entries_iter:
        if not isinstance(item, dict):
            continue
        adm_no = _normalize_adm(item.get("admissionNo"))
        if not adm_no:
            continue
        absent = bool(item.get("absent"))
        if absent:
            normalized_marks[adm_no] = {
                "examScore": None,
                "internalScore": None,
                "score": None,
                "absent": True,
            }
            continue

        if has_internals:
            raw_exam_score = item.get("examScore")
            raw_internal_score = item.get("internalScore")
            exam_blank = raw_exam_score is None or str(raw_exam_score).strip() == ""
            int_blank = raw_internal_score is None or str(raw_internal_score).strip() == ""
            if exam_blank and int_blank:
                continue
            try:
                exam_val = round(float(0.0 if exam_blank else raw_exam_score), 1)
                internal_val = round(float(0.0 if int_blank else raw_internal_score), 1)
            except (TypeError, ValueError):
                return jsonify({"error": f"Invalid exam/internal marks for {adm_no}."}), 400
            err_exam = _validate_mark_range(f"{subject} Exam marks for {adm_no}", exam_val, exam_max)
            if err_exam:
                return jsonify({"error": err_exam}), 400
            err_int = _validate_mark_range(f"{subject} Internal marks for {adm_no}", internal_val, internal_max)
            if err_int:
                return jsonify({"error": err_int}), 400
            total_val = round(exam_val + internal_val, 1)
            normalized_marks[adm_no] = {
                "examScore": exam_val,
                "internalScore": internal_val,
                "score": total_val,
                "absent": False,
            }
        else:
            raw_score = item.get("score")
            if raw_score is None or str(raw_score).strip() == "":
                raw_score = item.get("examScore")
            if raw_score is None or str(raw_score).strip() == "":
                continue
            try:
                score_val = round(float(raw_score), 1)
            except (TypeError, ValueError):
                return jsonify({"error": f"Invalid score for {adm_no}: {raw_score}"}), 400
            err_score = _validate_mark_range(f"{subject} marks for {adm_no}", score_val, total_max)
            if err_score:
                return jsonify({"error": err_score}), 400
            normalized_marks[adm_no] = {
                "examScore": score_val,
                "internalScore": 0.0,
                "score": score_val,
                "absent": False,
            }

    if not normalized_marks:
        return jsonify({"error": "Enter marks or mark absent for at least one student."}), 400

    try:
        all_students = _load_erp_collection("erp_students", ERP_STUDENTS_TMP_FILE)
    except RuntimeError as e:
        return jsonify({"error": str(e)}), 500
    students_by_adm = {
        _normalize_adm(s.get("admissionNo")): s
        for s in all_students
        if s.get("admissionNo")
    }
    for adm_no in normalized_marks.keys():
        stu = students_by_adm.get(adm_no)
        if not stu:
            return jsonify({"error": f"Student {adm_no} not found."}), 404
        scope_err = _verify_student_class_scope(user, stu, grade, section)
        if scope_err:
            return jsonify(scope_err[0]), scope_err[1]

    doc_id = _exam_doc_id(exam_name, grade, section, subject)
    now_iso = datetime.datetime.now(datetime.timezone.utc).isoformat().replace("+00:00", "Z")
    exam_doc = {
        "id": doc_id,
        "examName": exam_name,
        "grade": grade,
        "section": section,
        "subject": subject,
        "examMax": exam_max,
        "internalMax": internal_max,
        "maxMarks": total_max,
        "hasInternals": has_internals,
        "marks": normalized_marks,
        "enteredBy": user.get("username", ""),
        "enteredByName": user.get("name", user.get("username", "")),
        "updatedAt": now_iso,
    }
    try:
        _save_erp_doc("erp_exams", ERP_EXAMS_TMP_FILE, doc_id, exam_doc)
    except RuntimeError as e:
        return jsonify({"error": str(e)}), 500

    _log_audit_event(
        "MARKS_SAVE",
        user,
        target=f"{exam_name} / {grade} - Sec {section} / {subject}",
        details={"savedCount": len(normalized_marks)},
    )
    return _no_store_json({"ok": True, "savedCount": len(normalized_marks)})


@app.route("/api/erp/exams/student-marks", methods=["GET", "POST"])
def erp_exams_student_marks_route():
    user = verify_erp_token()
    if not user:
        return jsonify({"error": "Unauthorized"}), 401

    role = user.get("role")
    if role not in ("principal", "teacher"):
        return jsonify({"error": "Forbidden"}), 403

    _ensure_erp_seeded()

    if request.method == "GET":
        exam_name = _canonical_exam_name(request.args.get("examName") or "FA-1") or "FA-1"
        admission_no = str(request.args.get("admissionNo") or "").strip()
        if not admission_no:
            return jsonify({"error": "admissionNo is required."}), 400

        try:
            students = _load_erp_collection("erp_students", ERP_STUDENTS_TMP_FILE)
            all_exams = _load_erp_collection("erp_exams", ERP_EXAMS_TMP_FILE)
        except RuntimeError as e:
            return jsonify({"error": str(e)}), 500

        student = _find_student_by_admission_no(students, admission_no)
        if not student:
            return jsonify({"error": "Student record not found."}), 404

        target_adm = str(student.get("admissionNo") or "").strip().upper()
        target_token = _normalize_admission_no_token(target_adm)
        grade, section, _ = _resolve_grade_section_for_user(
            user,
            request.args.get("grade") or student.get("grade"),
            request.args.get("section") or student.get("section") or "A",
            default_grade="",
            default_section="A",
        )

        scope_err = _verify_student_class_scope(user, student, grade, section)
        if scope_err:
            return jsonify(scope_err[0]), scope_err[1]

        if not grade or not section:
            return jsonify({"error": "Valid grade and section are required."}), 400

        eligible_subjects = _get_eligible_subjects_for_class_section(grade, section)
        subjects_out = []
        for subj in eligible_subjects:
            scheme = _get_subject_scheme(exam_name, grade, section, subj)
            target_doc = next(
                (
                    d for d in all_exams
                    if str(d.get("examName") or "").strip().lower() == exam_name.lower()
                    and d.get("grade") == grade
                    and str(d.get("section") or "A").upper() == section
                    and str(d.get("subject") or "").strip().lower() == subj.lower()
                ),
                None,
            )
            marks_map = (target_doc or {}).get("marks") or {}
            raw_entry = marks_map.get(target_adm)
            if raw_entry is None:
                for k, v in marks_map.items():
                    if _normalize_admission_no_token(k) == target_token:
                        raw_entry = v
                        break

            exam_score, internal_score, total_score, absent = _extract_subject_scores(raw_entry, scheme)
            already_entered = bool(absent or total_score is not None)
            subjects_out.append({
                "subject": subj,
                "examMax": scheme["examMax"],
                "internalMax": scheme["internalMax"],
                "maxMarks": scheme["totalMax"],
                "hasInternals": scheme["hasInternals"],
                "alreadyEntered": already_entered,
                "examScore": exam_score,
                "internalScore": internal_score,
                "score": total_score,
                "absent": absent,
            })

        return _no_store_json({
            "examName": exam_name,
            "grade": grade,
            "section": section,
            "student": {
                "admissionNo": target_adm,
                "rollNo": str(student.get("rollNo") or ""),
                "studentName": str(student.get("studentName") or ""),
            },
            "subjects": subjects_out,
        })

    # POST: Upsert all eligible subjects for a single student in one exam
    data = request.get_json(silent=True) or {}
    exam_name = _canonical_exam_name(data.get("examName"))
    admission_no = str(data.get("admissionNo") or "").strip()
    raw_entries = data.get("entries")
    if raw_entries is None:
        raw_entries = data.get("subjects")

    if not exam_name or not admission_no:
        return jsonify({"error": "examName and admissionNo are required."}), 400
    if not isinstance(raw_entries, list) or not raw_entries:
        return jsonify({"error": "entries list is required."}), 400

    try:
        students = _load_erp_collection("erp_students", ERP_STUDENTS_TMP_FILE)
        all_exams = _load_erp_collection("erp_exams", ERP_EXAMS_TMP_FILE)
    except RuntimeError as e:
        return jsonify({"error": str(e)}), 500

    student = _find_student_by_admission_no(students, admission_no)
    if not student:
        return jsonify({"error": "Student record not found."}), 404

    target_adm = str(student.get("admissionNo") or "").strip().upper()
    target_token = _normalize_admission_no_token(target_adm)
    grade, section, _ = _resolve_grade_section_for_user(
        user,
        data.get("grade") or student.get("grade"),
        data.get("section") or student.get("section") or "A",
        default_grade="",
        default_section="A",
    )
    scope_err = _verify_student_class_scope(user, student, grade, section)
    if scope_err:
        return jsonify(scope_err[0]), scope_err[1]
    if not grade or not section:
        return jsonify({"error": "Valid grade and section are required."}), 400

    docs_index = {}
    for d in all_exams:
        key = (
            str(d.get("examName") or "").strip().lower(),
            d.get("grade"),
            str(d.get("section") or "A").upper(),
            str(d.get("subject") or "").strip().lower(),
        )
        docs_index[key] = d

    now_iso = datetime.datetime.now(datetime.timezone.utc).isoformat().replace("+00:00", "Z")
    docs_to_save = {}
    saved_count = 0
    cleared_count = 0

    for item in raw_entries:
        if not isinstance(item, dict):
            continue
        raw_subj = str(item.get("subject") or "").strip()
        if not raw_subj:
            continue
        scheme = _get_subject_scheme(exam_name, grade, section, raw_subj)
        if not scheme["eligible"]:
            return jsonify({"error": scheme["error"]}), 400

        subject = scheme["subject"]
        exam_max = scheme["examMax"]
        internal_max = scheme["internalMax"]
        total_max = scheme["totalMax"]
        has_internals = scheme["hasInternals"]

        absent = bool(item.get("absent"))
        student_entry = None
        is_blank = False

        if absent:
            student_entry = {
                "examScore": None,
                "internalScore": None,
                "score": None,
                "absent": True,
            }
        elif has_internals:
            raw_exam_score = item.get("examScore")
            raw_internal_score = item.get("internalScore")
            exam_blank = raw_exam_score is None or str(raw_exam_score).strip() == ""
            int_blank = raw_internal_score is None or str(raw_internal_score).strip() == ""
            if exam_blank and int_blank:
                is_blank = True
            else:
                try:
                    exam_val = round(float(0.0 if exam_blank else raw_exam_score), 1)
                    internal_val = round(float(0.0 if int_blank else raw_internal_score), 1)
                except (TypeError, ValueError):
                    return jsonify({"error": f"Invalid exam/internal marks for {subject}."}), 400
                err_exam = _validate_mark_range(f"{subject} Exam marks", exam_val, exam_max)
                if err_exam:
                    return jsonify({"error": err_exam}), 400
                err_int = _validate_mark_range(f"{subject} Internal marks", internal_val, internal_max)
                if err_int:
                    return jsonify({"error": err_int}), 400
                student_entry = {
                    "examScore": exam_val,
                    "internalScore": internal_val,
                    "score": round(exam_val + internal_val, 1),
                    "absent": False,
                }
        else:
            raw_score = item.get("score")
            if raw_score is None or str(raw_score).strip() == "":
                raw_score = item.get("examScore")
            if raw_score is None or str(raw_score).strip() == "":
                is_blank = True
            else:
                try:
                    score_val = round(float(raw_score), 1)
                except (TypeError, ValueError):
                    return jsonify({"error": f"Invalid score for {subject}: {raw_score}"}), 400
                err_score = _validate_mark_range(f"{subject} marks", score_val, total_max)
                if err_score:
                    return jsonify({"error": err_score}), 400
                student_entry = {
                    "examScore": score_val,
                    "internalScore": 0.0,
                    "score": score_val,
                    "absent": False,
                }

        existing_doc = docs_index.get((exam_name.lower(), grade, section, subject.lower()))
        marks_map = dict((existing_doc or {}).get("marks") or {})
        matching_keys = [k for k in marks_map.keys() if _normalize_admission_no_token(k) == target_token]

        if is_blank:
            if not existing_doc or not matching_keys:
                continue
            for k in matching_keys:
                marks_map.pop(k, None)
            cleared_count += 1
        else:
            for k in matching_keys:
                if k != target_adm:
                    marks_map.pop(k, None)
            marks_map[target_adm] = student_entry
            saved_count += 1

        doc_id = (existing_doc or {}).get("id") or _exam_doc_id(exam_name, grade, section, subject)
        exam_doc = {
            "id": doc_id,
            "examName": exam_name,
            "grade": grade,
            "section": section,
            "subject": subject,
            "examMax": exam_max,
            "internalMax": internal_max,
            "maxMarks": total_max,
            "hasInternals": has_internals,
            "marks": marks_map,
            "enteredBy": user.get("username", ""),
            "enteredByName": user.get("name", user.get("username", "")),
            "updatedAt": now_iso,
        }
        docs_to_save[doc_id] = exam_doc

    if saved_count == 0 and cleared_count == 0:
        return jsonify({"error": "Enter marks or mark absent for at least one subject."}), 400

    try:
        _batch_save_erp_docs("erp_exams", ERP_EXAMS_TMP_FILE, docs_to_save)
    except RuntimeError as e:
        return jsonify({"error": str(e)}), 500

    _clear_erp_draft(user.get("username"), "marks", f"{exam_name}__{grade}__{section}__{target_adm}")
    _log_audit_event(
        "MARKS_SAVE",
        user,
        target=f"{exam_name} / {grade} - Sec {section} / {target_adm}",
        details={"savedCount": saved_count, "clearedCount": cleared_count},
    )
    return _no_store_json({"ok": True, "savedCount": saved_count, "clearedCount": cleared_count})


@app.route("/api/erp/exams/progress/<path:admission_no>", methods=["GET"])
def erp_exams_progress_route(admission_no):
    user = verify_erp_token()
    if not user:
        return jsonify({"error": "Unauthorized"}), 401

    _ensure_erp_seeded()
    role = user.get("role")
    if role == "parent":
        if (
            _normalize_adm(admission_no) != _normalize_adm(user.get("admissionNo"))
            and _normalize_admission_no_token(admission_no) != _normalize_admission_no_token(user.get("admissionNo"))
        ):
            return jsonify({"error": "Forbidden"}), 403
    elif role not in ("principal", "teacher"):
        return jsonify({"error": "Forbidden"}), 403

    try:
        students = _load_erp_collection("erp_students", ERP_STUDENTS_TMP_FILE)
        all_exams = _load_erp_collection("erp_exams", ERP_EXAMS_TMP_FILE)
    except RuntimeError as e:
        return jsonify({"error": str(e)}), 500

    student = _find_student_by_admission_no(students, admission_no)
    if not student:
        return jsonify({"error": "Student record not found."}), 404

    if role == "teacher":
        access_err = _check_teacher_class_access(user, student.get("grade"), student.get("section"))
        if access_err:
            return jsonify(access_err[0]), access_err[1]

    target_adm = str(student.get("admissionNo") or "").strip().upper()
    target_token = _normalize_admission_no_token(target_adm)
    stu_grade = str(student.get("grade") or "")
    stu_section = str(student.get("section") or "A").upper()
    requested_exam = _canonical_exam_name(request.args.get("examName"))

    exams_by_name = {}
    for doc in all_exams:
        same_class = (
            doc.get("grade") == stu_grade
            and str(doc.get("section") or "A").upper() == stu_section
        )
        marks_map = doc.get("marks") or {}
        entry = marks_map.get(target_adm)
        if entry is None:
            for k, v in marks_map.items():
                if _normalize_admission_no_token(k) == target_token:
                    entry = v
                    break
        if not same_class or not isinstance(entry, dict):
            continue

        exam_name = str(doc.get("examName") or "Exam").strip()
        raw_subject = str(doc.get("subject") or "").strip()
        scheme = _get_subject_scheme(exam_name, stu_grade, stu_section, raw_subject)
        if not scheme["eligible"]:
            continue

        subject = scheme["subject"]
        exam_score, internal_score, total_score, absent = _extract_subject_scores(entry, scheme)
        if not absent and total_score is None:
            continue

        total_max = scheme["totalMax"]
        pct = round((total_score / total_max) * 100, 1) if (total_score is not None and total_max > 0) else 0.0
        grade_letter = "AB" if absent else _calculate_grade(pct)
        passed = False if absent else (pct >= 35.0)

        bucket = exams_by_name.setdefault(exam_name, {
            "examName": exam_name,
            "subjects": [],
            "totalObtained": 0.0,
            "totalMax": 0.0,
            "allPassed": True,
        })
        bucket["subjects"].append({
            "subject": subject,
            "examMax": scheme["examMax"],
            "internalMax": scheme["internalMax"],
            "maxMarks": total_max,
            "hasInternals": scheme["hasInternals"],
            "examScore": exam_score,
            "internalScore": internal_score,
            "score": total_score,
            "absent": absent,
            "percentage": pct,
            "grade": grade_letter,
            "passed": passed,
        })
        bucket["totalMax"] += total_max
        if total_score is not None:
            bucket["totalObtained"] += total_score
        if not passed:
            bucket["allPassed"] = False

    order_map = {name.lower(): idx for idx, name in enumerate(DEFAULT_EXAM_NAMES)}
    subj_order = {s.lower(): idx for idx, s in enumerate(BASE_EXAM_SUBJECTS + ["IIT"])}

    exams_out = []
    for ename in sorted(exams_by_name.keys(), key=lambda n: (order_map.get(n.lower(), 99), n)):
        b = exams_by_name[ename]
        b["subjects"].sort(key=lambda s: (subj_order.get(s["subject"].lower(), 99), s["subject"]))
        total_obt = round(b["totalObtained"], 1)
        total_max = round(b["totalMax"], 1)
        pct = round((total_obt / total_max) * 100, 1) if total_max > 0 else 0.0
        subj_count = len(b["subjects"])
        if subj_count == 0:
            result_status = "PENDING"
            overall_grade = "—"
        else:
            overall_grade = _calculate_grade(pct)
            result_status = "PASS" if b["allPassed"] else "NEEDS IMPROVEMENT"

        exams_out.append({
            "examName": b["examName"],
            "subjects": b["subjects"],
            "totalObtained": total_obt,
            "totalMax": total_max,
            "percentage": pct,
            "overallGrade": overall_grade,
            "resultStatus": result_status,
        })

    available_exams = [e["examName"] for e in exams_out]
    if requested_exam:
        selected_exam = requested_exam
    elif available_exams:
        selected_exam = available_exams[-1]
    else:
        selected_exam = ""

    return _no_store_json({
        "student": {
            "admissionNo": target_adm,
            "studentName": str(student.get("studentName") or ""),
            "grade": stu_grade,
            "section": stu_section,
            "rollNo": str(student.get("rollNo") or ""),
            "guardianName": str(student.get("guardianName") or ""),
            "phone": str(student.get("phone") or ""),
        },
        "selectedExam": selected_exam,
        "availableExams": available_exams,
        "exams": exams_out,
    })


# --- ERP AI Command & Data Assistant (Principal & Scoped Teachers Only) ---

_AI_PRINCIPAL_ONLY_WRITE_ACTIONS = {
    "post_notice",
    "edit_notice",
    "delete_notice",
    "delete_all_notices",
    "delete_notices",
    "add_student",
    "add_students",
    "update_student",
    "update_students",
    "update_student_details",
    "delete_student",
    "delete_students",
    "update_vacancies",
    "toggle_admissions",
    "record_fee_payment",
    "update_fee",
    "fee_structure",
    "set_fee_structure",
    "edit_fee_receipt",
    "delete_fee_receipt",
    "manage_teachers",
    "manage_admissions",
    "manage_website_settings",
}

_AI_TEACHER_ALLOWED_WRITE_ACTIONS = {
    "mark_attendance",
    "manage_holidays",
    "clear_attendance",
    "update_marks",
    "clear_marks",
}

_AI_DESTRUCTIVE_ACTIONS = {
    "delete_notice",
    "delete_all_notices",
    "delete_notices",
    "delete_student",
    "delete_students",
    "delete_fee_receipt",
    "clear_attendance",
    "clear_marks",
}

_AI_READ_QUERY_TYPES = {
    "attendance_today",
    "attendance_summary",
    "attendance_below_threshold",
    "attendance_student",
    "marks_summary",
    "marks_student",
    "fees_summary",
    "fees_pending",
    "fees_student",
    "students_lookup",
    "student_lookup",
    "student_filter",
    "notices_list",
    "list_notices",
    "class_strength",
    "list_admission_requests",
    "seat_availability",
    "seats_status",
    "admissions_status",
    "admissions_list",
    "teachers_list",
    "memories_list",
    "messages_list",
    "school_overview",
}

_AI_STUDENT_COMPULSORY_FIELDS = {
    "studentName": "Student Name",
    "grade": "Class",
    "section": "Section",
    "admissionNo": "Admission No",
    "status": "Status",
}

_AI_STUDENT_OPTIONAL_FIELDS = {
    "phone": "Phone",
    "guardianName": "Guardian Name",
    "email": "Email",
    "address": "Address",
    "birthDate": "Date of Birth",
    "gender": "Gender",
    "rollNo": "Roll No",
    "bloodGroup": "Blood Group",
    "notes": "Notes",
    "remarks": "Remarks",
}

_AI_STUDENT_FIELD_ALIASES = {
    "studentname": "studentName",
    "student_name": "studentName",
    "name": "studentName",
    "full_name": "studentName",
    "fullname": "studentName",
    "grade": "grade",
    "class": "grade",
    "class_name": "grade",
    "classname": "grade",
    "std": "grade",
    "section": "section",
    "sec": "section",
    "admissionno": "admissionNo",
    "admission_no": "admissionNo",
    "adm_no": "admissionNo",
    "admno": "admissionNo",
    "status": "status",
    "phone": "phone",
    "parent_phone": "phone",
    "parentphone": "phone",
    "phone_number": "phone",
    "phonenumber": "phone",
    "mobile": "phone",
    "mobile_number": "phone",
    "contact": "phone",
    "number": "phone",
    "guardianname": "guardianName",
    "guardian_name": "guardianName",
    "guardian": "guardianName",
    "parent": "guardianName",
    "parentname": "guardianName",
    "parent_name": "guardianName",
    "father": "guardianName",
    "fathername": "guardianName",
    "father_name": "guardianName",
    "mother": "guardianName",
    "mothername": "guardianName",
    "mother_name": "guardianName",
    "email": "email",
    "mail": "email",
    "address": "address",
    "addr": "address",
    "birthdate": "birthDate",
    "birth_date": "birthDate",
    "dob": "birthDate",
    "dateofbirth": "birthDate",
    "date_of_birth": "birthDate",
    "gender": "gender",
    "sex": "gender",
    "rollno": "rollNo",
    "roll_no": "rollNo",
    "rollnumber": "rollNo",
    "roll_number": "rollNo",
    "roll": "rollNo",
    "bloodgroup": "bloodGroup",
    "blood_group": "bloodGroup",
    "blood": "bloodGroup",
    "notes": "notes",
    "note": "notes",
    "remarks": "remarks",
    "remark": "remarks",
}

_AI_CLEAR_INTENT_RE = re.compile(
    r"\b(?:"
    r"keep\s+(?:it\s+)?(?:empty|blank)|"
    r"leave\s+(?:it\s+)?(?:empty|blank)|"
    r"make\s+(?:it\s+)?(?:empty|blank)|"
    r"set\s+(?:it\s+)?(?:to\s+)?(?:empty|blank)|"
    r"(?:empty|blank)\s+ga\s+unchu|"
    r"khali\s+(?:ga\s+)?unchu|"
    r"teesey|teesesey|teeyandi|"
    r"erase|unset|clear\s+(?:out\s+)?|wipe\s+(?:out\s+)?"
    r")\b"
    r"|"
    r"\b(?:remove|delete|drop)\s+(?:that\s+|the\s+|this\s+|his\s+|her\s+)?"
    r"(?:it|that|number|phone|mobile|contact|email|mail|address|dob|birth\s*date|roll(?:\s*no\.?)?|guardian|parent|father|mother|gender|blood(?:\s*group)?|notes?|remarks?|description|message|content|title|name|class|grade|section|admission(?:\s*no\.?)?|marks?|attendance|seats?)\b",
    re.IGNORECASE,
)


def _ai_canonical_student_field(raw_key):
    cleaned = re.sub(r"[^a-z0-9_]", "", str(raw_key or "").strip().lower().replace(" ", "_").replace("-", "_"))
    return _AI_STUDENT_FIELD_ALIASES.get(cleaned, "")


def _ai_is_clear_intent(text):
    raw = str(text or "").strip()
    if not raw:
        return False
    if _AI_CLEAR_INTENT_RE.search(raw):
        return True
    low = raw.lower()
    if any(k in low for k in ("remove", "clear", "erase", "empty", "blank", "teesey", "khali")) and any(
        k in low for k in ("it", "that", "empty", "blank", "number", "phone", "field", "unchu", "value")
    ):
        return True
    return False


def _ai_extract_student_fields_from_text(text):
    low = str(text or "").lower()
    found = []
    checks = [
        ("phone", r"\b(?:parent\s*phone|phone\s*number|mobile\s*number|phone|mobile|contact|number)\b"),
        ("guardianName", r"\b(?:guardian(?:\s*name)?|parent(?:\s*name)?|father(?:\s*name)?|mother(?:\s*name)?)\b"),
        ("email", r"\b(?:e-?mail)\b"),
        ("address", r"\b(?:address)\b"),
        ("birthDate", r"\b(?:date\s*of\s*birth|birth\s*date|dob)\b"),
        ("gender", r"\b(?:gender|sex)\b"),
        ("rollNo", r"\b(?:roll\s*(?:no\.?|number)?)\b"),
        ("bloodGroup", r"\b(?:blood\s*group|blood)\b"),
        ("notes", r"\b(?:notes?)\b"),
        ("remarks", r"\b(?:remarks?)\b"),
        ("studentName", r"\b(?:student\s*name|full\s*name|\bname\b)\b"),
        ("admissionNo", r"\b(?:admission\s*(?:no\.?|number))\b"),
        ("grade", r"\b(?:class|grade|std)\b"),
        ("section", r"\b(?:section|sec)\b"),
    ]
    for field_key, pat in checks:
        if re.search(pat, low):
            if field_key == "studentName" and any(k in low for k in ("guardian name", "parent name", "father name", "mother name")):
                # Avoid double-counting "guardian name" as "studentName" unless "student name" is also present
                if not re.search(r"\b(?:student|full)\s+name\b", low):
                    continue
            if field_key not in found:
                found.append(field_key)
    return found


def _ai_resolve_context_from_history(history):
    """Extract the most recently discussed student, field, notice, fee receipt, or pending user command from chat history."""
    ctx = {
        "admission_no": "",
        "student_query": "",
        "field": "",
        "domain": "",
        "notice_title": "",
        "receipt_no": "",
        "last_user_command": "",
        "last_assistant_text": "",
    }
    if not isinstance(history, list):
        return ctx

    for item in reversed(history):
        if not isinstance(item, dict):
            continue
        role_raw = str(item.get("role") or "").strip().lower()
        txt = str(item.get("text") or item.get("content") or "").strip()
        if not txt:
            continue

        if role_raw == "user" and not ctx["last_user_command"]:
            ctx["last_user_command"] = txt
        if role_raw in ("assistant", "model") and not ctx["last_assistant_text"]:
            ctx["last_assistant_text"] = txt

        if not ctx["admission_no"]:
            adm_m = re.search(r"\b(VBHS[-_][A-Za-z0-9-]+|VBHS\d+[A-Za-z0-9-]*)\b", txt, re.IGNORECASE)
            if adm_m:
                ctx["admission_no"] = adm_m.group(1).upper()

        if not ctx["receipt_no"]:
            rcp_m = re.search(r"\b(RCP[-_]?[A-Za-z0-9-]+|VBHS-RCP-\d+-\d+)\b", txt, re.IGNORECASE)
            if rcp_m:
                ctx["receipt_no"] = rcp_m.group(1).upper()

        if not ctx["notice_title"]:
            not_m = re.search(r"\bnotice\s+['\"]([^'\"]{2,80})['\"]", txt, re.IGNORECASE)
            if not not_m:
                not_m = re.search(r"\b(?:edit|update|change|modify)\s+(?:the\s+)?(?:notice|circular)\s+['\"]?([A-Za-z0-9][^'\n:]{2,60})['\"]?", txt, re.IGNORECASE)
            if not_m:
                ctx["notice_title"] = not_m.group(1).strip()

        if not ctx["student_query"]:
            for pat in (
                r"\bfor\s+([A-Z][A-Za-z.\s]{1,40}?)\s*\(VBHS[-_][A-Za-z0-9-]+\)",
                r"\b([A-Z][A-Za-z.\s]{1,40}?)\s*\(VBHS[-_][A-Za-z0-9-]+\)",
                r"\b(?:update|edit|clear|find)\s+(?:the\s+)?(?:phone|mobile|address|email|dob|guardian|roll|student|blood\s*group|notes?|remarks?)\s+(?:of|for)\s+([A-Za-z][A-Za-z.\s]{1,35}?)(?:\s+to\b|$)",
            ):
                m_sq = re.search(pat, txt)
                if m_sq:
                    ctx["student_query"] = m_sq.group(1).strip(" ,.-")
                    break

        if not ctx["field"]:
            fields_in_txt = _ai_extract_student_fields_from_text(txt)
            # Prefer specific optional fields over generic labels if multiple appear
            for f in fields_in_txt:
                if f in _AI_STUDENT_OPTIONAL_FIELDS:
                    ctx["field"] = f
                    break
            if not ctx["field"] and fields_in_txt:
                ctx["field"] = fields_in_txt[0]

        if not ctx["domain"]:
            low_t = txt.lower()
            if ctx["admission_no"] or ctx["student_query"] or any(k in low_t for k in ("phone", "guardian", "birth", "address", "student profile")):
                ctx["domain"] = "student"
            elif "notice" in low_t or ctx["notice_title"]:
                ctx["domain"] = "notice"
            elif "receipt" in low_t or "fee" in low_t:
                ctx["domain"] = "fee"

    return ctx


def _ai_format_inr(val):
    num = float(val or 0)
    if num.is_integer():
        return f"₹{int(num):,}"
    return f"₹{num:,.2f}"


def _ai_teacher_scope_label(user):
    t_grade = str(user.get("assignedGrade") or "").strip()
    t_section = str(user.get("assignedSection") or "").strip().upper()
    g_label = "All Classes" if t_grade.upper() == "ALL" else (t_grade or "Unassigned")
    s_label = "All Sections" if t_section == "ALL" else (f"Section {t_section}" if t_section else "Unassigned")
    return f"{g_label} - {s_label}"


def _ai_extract_grade_section_from_text(text):
    raw = str(text or "")
    grade = ""
    section = ""

    if re.search(r"\blkg\b", raw, re.IGNORECASE):
        grade = "LKG"
    elif re.search(r"\bukg\b", raw, re.IGNORECASE):
        grade = "UKG"
    else:
        m = re.search(r"\b(?:class|grade|std)\.?\s*(10|[1-9])(?:st|nd|rd|th)?\b", raw, re.IGNORECASE)
        if not m:
            m = re.search(r"\b(10|[1-9])(?:st|nd|rd|th)(?:\s*(?:class|grade|std))?\b", raw, re.IGNORECASE)
        if not m:
            m = re.search(r"\b(10|[1-9])\s*[- ]+\s*([A-D])\b", raw, re.IGNORECASE)
        if not m:
            m = re.search(r"\b(10|[1-9])([A-D])\b", raw, re.IGNORECASE)
        if m:
            grade = f"Class {m.group(1)}"
        else:
            rom_m = re.search(r"\b(?:class|grade|std)\.?\s*(x|ix|viii|vii|vi|iv|v|iii|ii|i)\b", raw, re.IGNORECASE)
            if not rom_m:
                rom_m = re.search(r"\b(IX|X)(?:\s*[- ]+\s*[A-D]\b|\s+(?:section|sec)\b)", raw)
            if rom_m:
                num_val = _ROMAN_CLASS_MAP.get(rom_m.group(1).lower())
                if num_val:
                    grade = f"Class {num_val}"

    sec_m = re.search(r"\b(?:section|sec)\.?\s*([A-D])\b", raw, re.IGNORECASE)
    if not sec_m:
        sec_m = re.search(r"\b(?:class|grade|std)\.?\s*(?:10|[1-9]|LKG|UKG|IX|X)(?:st|nd|rd|th)?\s*[- ]+\s*([A-D])\b", raw, re.IGNORECASE)
    if not sec_m:
        sec_m = re.search(r"\b(?:10|[1-9])(?:st|nd|rd|th)?\s*[- ]+\s*([A-D])\b", raw, re.IGNORECASE)
    if not sec_m:
        sec_m = re.search(r"\b(?:10|[1-9])([A-D])\b", raw, re.IGNORECASE)
    if not sec_m:
        sec_m = re.search(r"\b(?:IX|X)\s*[- ]+\s*([A-D])\b", raw)
    if sec_m:
        section = sec_m.group(1).upper()

    return grade, section


_MONTH_ABBR_MAP = {
    "jan": 1, "january": 1, "feb": 2, "february": 2, "mar": 3, "march": 3,
    "apr": 4, "april": 4, "may": 5, "jun": 6, "june": 6, "jul": 7, "july": 7,
    "aug": 8, "august": 8, "sep": 9, "sept": 9, "september": 9,
    "oct": 10, "october": 10, "nov": 11, "november": 11, "dec": 12, "december": 12,
}


def _ai_parse_date_token(tok, default_year=None):
    """Parse YYYY-MM-DD, DD MMM [YYYY], MMM DD [YYYY], today/tomorrow/yesterday into YYYY-MM-DD."""
    s = str(tok or "").strip()
    if not s:
        return ""
    low = s.lower()
    today_ist = _ist_today_str()
    try:
        today_dt = datetime.datetime.strptime(today_ist, "%Y-%m-%d")
    except ValueError:
        today_dt = datetime.datetime.now()
    yr = int(default_year or today_dt.year)

    if low in ("today", "ee roju", "eroju", "needu"):
        return today_ist
    if low in ("yesterday", "ninna"):
        return (today_dt - datetime.timedelta(days=1)).strftime("%Y-%m-%d")
    if low in ("tomorrow", "repu"):
        return (today_dt + datetime.timedelta(days=1)).strftime("%Y-%m-%d")

    iso_d = _normalize_attendance_date(s)
    if iso_d and re.fullmatch(r"\d{4}-\d{2}-\d{2}", s):
        return iso_d

    m_dm = re.fullmatch(r"(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]+)(?:,?\s*(\d{4}))?", s)
    if m_dm:
        mon = _MONTH_ABBR_MAP.get(m_dm.group(2).lower())
        if mon:
            try:
                return datetime.date(int(m_dm.group(3) or yr), mon, int(m_dm.group(1))).strftime("%Y-%m-%d")
            except ValueError:
                return ""
    m_md = re.fullmatch(r"([A-Za-z]+)\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s*(\d{4}))?", s)
    if m_md:
        mon = _MONTH_ABBR_MAP.get(m_md.group(1).lower())
        if mon:
            try:
                return datetime.date(int(m_md.group(3) or yr), mon, int(m_md.group(2))).strftime("%Y-%m-%d")
            except ValueError:
                return ""
    return ""


def _ai_parse_date_range(text, date_from="", date_to="", default_date=""):
    """Return sorted list of YYYY-MM-DD dates from params or text ranges like '25 Dec to 27 Dec'."""
    d_from = _normalize_attendance_date(date_from) if date_from else ""
    d_to = _normalize_attendance_date(date_to) if date_to else ""
    raw = str(text or "")

    if not d_from or not d_to:
        # Check "YYYY-MM-DD to YYYY-MM-DD"
        m_iso = re.search(r"\b(\d{4}-\d{2}-\d{2})\s*(?:to|until|till|-|–)\s*(\d{4}-\d{2}-\d{2})\b", raw, re.IGNORECASE)
        if m_iso:
            d_from, d_to = m_iso.group(1), m_iso.group(2)
        else:
            # Check "25 Dec to 27 Dec" / "Dec 25 to Dec 27" / "25th Dec to 27th Dec"
            m_txt = re.search(
                r"\b(\d{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]{3,9}(?:,?\s*\d{4})?|[A-Za-z]{3,9}\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s*\d{4})?)\s*(?:to|until|till|-|–)\s*"
                r"(\d{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]{3,9}(?:,?\s*\d{4})?|[A-Za-z]{3,9}\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s*\d{4})?)\b",
                raw,
                re.IGNORECASE,
            )
            if m_txt:
                p1 = _ai_parse_date_token(m_txt.group(1))
                p2 = _ai_parse_date_token(m_txt.group(2), default_year=p1[:4] if p1 else None)
                if p1 and p2:
                    d_from, d_to = p1, p2

    if not d_from:
        # Single named date like "25 Dec" in text
        m_one = re.search(r"\b(\d{1,2}(?:st|nd|rd|th)?\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*(?:,?\s*\d{4})?)\b", raw, re.IGNORECASE)
        if m_one:
            d_from = _ai_parse_date_token(m_one.group(1))

    if d_from and not d_to:
        return [d_from]
    if d_from and d_to:
        try:
            dt1 = datetime.datetime.strptime(d_from, "%Y-%m-%d").date()
            dt2 = datetime.datetime.strptime(d_to, "%Y-%m-%d").date()
            if dt2 < dt1:
                dt1, dt2 = dt2, dt1
            days = (dt2 - dt1).days + 1
            return [(dt1 + datetime.timedelta(days=i)).strftime("%Y-%m-%d") for i in range(min(days, 60))]
        except ValueError:
            pass

    fallback = _normalize_attendance_date(default_date) or _ist_today_str()
    return [fallback]


def _ai_extract_section_pairs(text):
    """Extract multiple (grade, section_or_empty) pairs from phrases like '10th C and 10th D' or 'Class 9 and Class 10'."""
    raw = str(text or "")
    pairs = []
    seen = set()

    # Pattern 1: "10th C and D" / "Class 10 C and D" -> grade + multiple sections
    m_multi_sec = re.search(
        r"\b(?:(?:class|grade|std)\.?\s*)?(10|[1-9]|lkg|ukg)(?:st|nd|rd|th)?\s*(?:sec|section)?\s*([A-D])\s*(?:,|and|&)\s*(?:sec|section)?\s*([A-D])\b",
        raw,
        re.IGNORECASE,
    )
    if m_multi_sec:
        g_tok = m_multi_sec.group(1).upper()
        g_norm = g_tok if g_tok in ("LKG", "UKG") else f"Class {g_tok}"
        for s_tok in (m_multi_sec.group(2).upper(), m_multi_sec.group(3).upper()):
            if (g_norm, s_tok) not in seen:
                seen.add((g_norm, s_tok))
                pairs.append((g_norm, s_tok))

    # Pattern 2: explicit "10th C and 10th D" or "Class 9 A, Class 10 B"
    for pat in (
        r"\b(?:class|grade|std)\.?\s*(10|[1-9]|lkg|ukg)(?:st|nd|rd|th)?\s*[- ]*\s*(?:(?:sec|section)\.?\s*)?([A-D])\b",
        r"\b(10|[1-9])(?:st|nd|rd|th)?\s*[- ]*\s*([A-D])\b",
    ):
        for m in re.finditer(pat, raw, re.IGNORECASE):
            g_tok = m.group(1).upper()
            g_norm = g_tok if g_tok in ("LKG", "UKG") else f"Class {g_tok}"
            s_tok = m.group(2).upper()
            if (g_norm, s_tok) not in seen:
                seen.add((g_norm, s_tok))
                pairs.append((g_norm, s_tok))

    # Pattern 3: standalone grades without explicit sections (e.g. "Class 9 and Class 10")
    if not pairs:
        for pat in (
            r"\b(?:class|grade|std)\.?\s*(10|[1-9]|lkg|ukg)(?:st|nd|rd|th)?\b",
            r"\b(10|[1-9])(?:st|nd|rd|th)\b",
            r"\b(lkg|ukg)\b",
        ):
            for m in re.finditer(pat, raw, re.IGNORECASE):
                g_tok = m.group(1).upper()
                g_norm = g_tok if g_tok in ("LKG", "UKG") else f"Class {g_tok}"
                if (g_norm, "") not in seen:
                    seen.add((g_norm, ""))
                    pairs.append((g_norm, ""))

    return pairs


def _ai_parse_roll_range(text):
    """Parse 'Roll 1 to 10' or 'roll 5-12' -> (start_int, end_int) or None."""
    m = re.search(r"\broll(?:\s*(?:no\.?|number|nos\.?))?\s*[:#]?\s*(\d{1,3})\s*(?:to|-|–)\s*(\d{1,3})\b", str(text or ""), re.IGNORECASE)
    if not m:
        return None
    a, b = int(m.group(1)), int(m.group(2))
    return (min(a, b), max(a, b))


def _ai_resolve_target_scope(params, raw_message, user, active_students, history=None, fee_by_adm=None, allow_single_from_history=True):
    """
    Universal Target Scope Resolver across ALL ERP modules:
    Resolves single, multiple_named, section, class_all_sections, filtered, or school_all.
    Strictly respects Teacher class/section assignment.
    """
    role = user.get("role", "teacher")
    low = str(raw_message or "").lower()

    # Teacher-allowed baseline students
    permitted_students = [
        s for s in active_students
        if role != "teacher" or not _check_teacher_class_access(user, s.get("grade"), s.get("section"))
    ]

    # Explicit target_scope or inferred bulk/single hints
    req_scope = str(params.get("target_scope") or "").strip().lower()
    req_pairs = params.get("section_pairs") if isinstance(params.get("section_pairs"), list) else []
    parsed_pairs = _ai_extract_section_pairs(raw_message)

    req_grade = _normalize_erp_grade(params.get("grade")) if params.get("grade") else ""
    req_sec = _normalize_erp_section(params.get("section")) if params.get("section") else ""

    if role == "teacher":
        t_grade = str(user.get("assignedGrade") or "").strip()
        t_sec = str(user.get("assignedSection") or "").strip().upper()
        if req_grade and t_grade.upper() != "ALL" and req_grade != t_grade:
            return {
                "status": "forbidden",
                "students": [],
                "response": _no_store_json({"error": f"Access denied. Limited to {_ai_teacher_scope_label(user)}.", "reply": f"I'm unable to do that because your account is restricted to {_ai_teacher_scope_label(user)}."}, 403),
            }
        if req_sec and t_sec != "ALL" and req_sec != t_sec:
            return {
                "status": "forbidden",
                "students": [],
                "response": _no_store_json({"error": f"Access denied. Limited to {_ai_teacher_scope_label(user)}.", "reply": f"I'm unable to do that because your account is restricted to {_ai_teacher_scope_label(user)}."}, 403),
            }
        if t_grade.upper() != "ALL":
            req_grade = t_grade
        if t_sec != "ALL":
            req_sec = t_sec

    # Check filters: gender, missing_phone, pending_fees, iit_only, roll_range
    gender_filter = str(params.get("filter_gender") or params.get("gender_filter") or "").strip().title()
    if not gender_filter:
        if any(w in low for w in ("all girls", "girls in", "female students", "all female students")):
            gender_filter = "Female"
        elif any(w in low for w in ("all boys", "boys in", "male students", "all male students")):
            gender_filter = "Male"

    missing_phone = bool(params.get("filter_missing_phone") or params.get("missing_phone")) or any(
        k in low for k in ("missing phone", "without phone", "no phone")
    )
    pending_fee_only = bool(params.get("filter_pending_fees")) or any(
        k in low for k in ("pending fee", "pending fees", "with dues", "fee due", "unpaid fees")
    )
    iit_only = bool(params.get("filter_iit") or (params.get("is_iit") and any(k in low for k in ("iit track", "iit students")))) or any(
        k in low for k in ("iit track students", "iit students", "iit foundation students")
    )
    roll_range = params.get("roll_range")
    if not (isinstance(roll_range, (list, tuple)) and len(roll_range) == 2):
        roll_range = _ai_parse_roll_range(raw_message)

    is_school_all = (
        req_scope == "school_all"
        or bool(params.get("apply_all_classes"))
        or any(
            k in low
            for k in (
                "whole school", "entire school", "all school", "all classes",
                "every student in school", "for each student", "for every student",
                "all active students", "every class", "prathi student", "school motham",
            )
        )
    )
    # If user says "for each student" WITH an explicit class like "All students of 10th", class takes precedence!
    if is_school_all and (req_grade or parsed_pairs):
        is_school_all = False

    has_class_bulk_phrase = any(
        k in low
        for k in (
            "all students", "every student", "whole class", "entire class", "whole section", "entire section",
            "andariki", "motham", "all girls", "all boys", "all pending", "all of class", "students of class",
            "all sections",
        )
    )

    adm_no = str(params.get("admission_no") or "").strip()
    roll_no = str(params.get("roll_no") or "").strip()
    stu_query = str(params.get("student_query") or "").strip()
    multi_names = [str(x).strip() for x in (params.get("target_students") or []) if str(x).strip()]

    # 1. Explicit named list (even across sections)
    if multi_names and len(multi_names) > 1:
        matched_list = []
        seen_adm = set()
        for q_item in multi_names:
            sr = find_matching_students(permitted_students, query=q_item, grade=req_grade, section=req_sec)
            if len(sr["matches"]) == 0:
                return {"status": "not_found", "students": [], "response": _no_store_json(_ai_format_no_student_match(q_item, sr))}
            if len(sr["matches"]) > 1:
                return {"status": "disambiguate", "students": sr["matches"], "response": _no_store_json(_ai_format_student_disambiguation(sr["matches"], q_item))}
            st = sr["matches"][0]
            if _stu_adm(st) not in seen_adm:
                seen_adm.add(_stu_adm(st))
                matched_list.append(st)
        return {
            "status": "ok",
            "scope_type": "multiple_named",
            "is_bulk": len(matched_list) > 1,
            "scope_badge": f"{'BULK' if len(matched_list) > 1 else 'SINGLE'} • {len(matched_list)} student(s)",
            "scope_label": ", ".join(f"{s.get('studentName')} ({s.get('admissionNo')})" for s in matched_list[:3]) + (f" +{len(matched_list) - 3} more" if len(matched_list) > 3 else ""),
            "students": matched_list,
        }

    # 2. Single student lookup when adm_no / roll_no / explicit student_query is present (without roll_range/bulk flags)
    if not roll_range and not gender_filter and not missing_phone and not pending_fee_only and not iit_only and not is_school_all and not has_class_bulk_phrase:
        if adm_no or roll_no or stu_query or (multi_names and len(multi_names) == 1):
            q_single = multi_names[0] if len(multi_names) == 1 else stu_query
            sr = find_matching_students(
                permitted_students,
                query=q_single,
                admission_no=adm_no,
                roll_no=roll_no,
                grade=req_grade,
                section=req_sec,
            )
            matches = sr["matches"]
            if len(matches) > 1:
                return {"status": "disambiguate", "students": matches, "response": _no_store_json(_ai_format_student_disambiguation(matches, q_single or adm_no or roll_no))}
            if not matches:
                return {"status": "not_found", "students": [], "response": _no_store_json(_ai_format_no_student_match(q_single or adm_no or roll_no, sr))}
            st = matches[0]
            return {
                "status": "ok",
                "scope_type": "single",
                "is_bulk": False,
                "scope_badge": "SINGLE • 1 record",
                "scope_label": f"{st.get('studentName')} ({st.get('admissionNo')}, {st.get('grade')} - Sec {st.get('section') or 'A'})",
                "students": [st],
            }

    # 3. Bulk / Multi-Section / Class / Filtered / School-Wide resolution
    pairs_to_use = []
    for p in req_pairs:
        if isinstance(p, (list, tuple)) and len(p) == 2:
            pg = _normalize_erp_grade(p[0])
            ps = _normalize_erp_section(p[1]) if p[1] else ""
            if pg:
                pairs_to_use.append((pg, ps))
    if not pairs_to_use and parsed_pairs:
        pairs_to_use = parsed_pairs
    if not pairs_to_use and (req_grade or req_sec):
        pairs_to_use = [(req_grade, req_sec)]

    has_any_filter = bool(gender_filter or missing_phone or pending_fee_only or iit_only or roll_range)
    if not is_school_all and not pairs_to_use and not has_any_filter:
        # Check history fallback for single student only when no bulk indicator was given
        if allow_single_from_history and history:
            hctx = _ai_resolve_context_from_history(history)
            if hctx.get("admission_no") or hctx.get("student_query"):
                sr = find_matching_students(permitted_students, query=hctx.get("student_query"), admission_no=hctx.get("admission_no"))
                if len(sr["matches"]) == 1:
                    st = sr["matches"][0]
                    return {
                        "status": "ok",
                        "scope_type": "single",
                        "is_bulk": False,
                        "scope_badge": "SINGLE • 1 record",
                        "scope_label": f"{st.get('studentName')} ({st.get('admissionNo')}, {st.get('grade')} - Sec {st.get('section') or 'A'})",
                        "students": [st],
                    }
        return {"status": "need_scope", "students": []}

    selected = []
    for stu in permitted_students:
        sg = _stu_grade(stu)
        ss = _stu_section(stu)
        if pairs_to_use:
            if not any((not pg or sg == pg) and (not ps or ss == ps) for pg, ps in pairs_to_use):
                continue
        if gender_filter and str(stu.get("gender") or "Male").lower() != gender_filter.lower():
            continue
        if missing_phone and str(stu.get("phone") or "").strip():
            continue
        if iit_only and not is_iit_eligible(sg, ss):
            continue
        if roll_range:
            rr_raw = str(_stu_roll(stu) or "").strip()
            if not rr_raw.isdigit() or not (int(roll_range[0]) <= int(rr_raw) <= int(roll_range[1])):
                continue
        if pending_fee_only and fee_by_adm is not None:
            view = _build_student_fee_view(stu, fee_by_adm.get(_normalize_admission_no_token(_stu_adm(stu))))
            if view["balanceDue"] <= 0:
                continue
        selected.append(stu)

    if not selected:
        desc = _ai_describe_search_scope(selected, req_grade, req_sec)
        return {
            "status": "empty",
            "students": [],
            "response": _no_store_json({
                "type": "answer",
                "reply": f"No active students matched the target criteria ({desc}).",
                "highlights": [], "columns": [], "rows": [], "suggested_followups": ["List all students"],
            }),
        }

    if is_school_all and not pairs_to_use and not has_any_filter:
        scope_type = "school_all"
        scope_label = f"All Active Students Across School ({len(selected)} students)"
    elif has_any_filter:
        scope_type = "filtered"
        parts = []
        if pairs_to_use:
            parts.append(", ".join(f"{pg}{f' Sec {ps}' if ps else ' (All Secs)'}" for pg, ps in pairs_to_use))
        if gender_filter:
            parts.append(f"{gender_filter}")
        if missing_phone:
            parts.append("Missing Phone")
        if pending_fee_only:
            parts.append("Pending Fees")
        if iit_only:
            parts.append("IIT Track")
        if roll_range:
            parts.append(f"Roll {roll_range[0]}–{roll_range[1]}")
        scope_label = f"{' • '.join(parts)} ({len(selected)} students)"
    elif len(pairs_to_use) == 1 and pairs_to_use[0][0] and not pairs_to_use[0][1]:
        scope_type = "class_all_sections"
        secs = sorted({_stu_section(s) for s in selected if _stu_section(s)})
        scope_label = f"{pairs_to_use[0][0]} (All Sections: {', '.join(secs)} • {len(selected)} students)"
    else:
        scope_type = "section"
        scope_label = ", ".join(f"{pg} Sec {ps or 'All'}" for pg, ps in pairs_to_use) + f" ({len(selected)} students)"

    return {
        "status": "ok",
        "scope_type": scope_type,
        "is_bulk": len(selected) > 1 or scope_type != "single",
        "scope_badge": f"{'BULK' if (len(selected) > 1 or scope_type != 'single') else 'SINGLE'} • {len(selected)} record{'s' if len(selected) != 1 else ''}",
        "scope_label": scope_label,
        "students": selected,
    }


def _ai_extract_json_object(raw_text):
    text = str(raw_text or "").strip()
    if not text:
        return None
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?\s*", "", text, flags=re.IGNORECASE)
        text = re.sub(r"\s*```$", "", text).strip()
    try:
        parsed = json.loads(text)
        if isinstance(parsed, dict):
            return parsed
    except Exception:
        pass

    start = text.find("{")
    if start == -1:
        return None
    depth = 0
    in_str = False
    escaped = False
    for idx in range(start, len(text)):
        ch = text[idx]
        if escaped:
            escaped = False
            continue
        if ch == "\\":
            escaped = True
            continue
        if ch == '"':
            in_str = not in_str
            continue
        if in_str:
            continue
        if ch == "{":
            depth += 1
        elif ch == "}":
            depth -= 1
            if depth == 0:
                candidate = text[start : idx + 1]
                try:
                    parsed = json.loads(candidate)
                    if isinstance(parsed, dict):
                        return parsed
                except Exception:
                    return None
    return None


def _call_erp_ai_gemini(api_key, system_instruction, history, user_message):
    contents = []
    if isinstance(history, list):
        for item in history[-6:]:
            if not isinstance(item, dict):
                continue
            txt = str(item.get("text") or item.get("content") or "").strip()
            if not txt:
                continue
            role_raw = str(item.get("role") or "user").strip().lower()
            gemini_role = "model" if role_raw in ("assistant", "model") else "user"
            contents.append({"role": gemini_role, "parts": [{"text": txt[:1200]}]})
    contents.append({"role": "user", "parts": [{"text": user_message}]})

    last_error = None
    for model_name in (PRIMARY_GEMINI_MODEL, FALLBACK_GEMINI_MODEL):
        try:
            if requests is not None:
                url = f"https://generativelanguage.googleapis.com/v1beta/models/{model_name}:generateContent"
                payload = {
                    "system_instruction": {"parts": [{"text": system_instruction}]},
                    "contents": contents,
                    "generationConfig": {
                        "maxOutputTokens": 1200,
                        "temperature": 0.1,
                    },
                }
                resp = requests.post(
                    url,
                    headers={
                        "Content-Type": "application/json",
                        "x-goog-api-key": api_key,
                    },
                    json=payload,
                    timeout=25,
                )
                if resp.status_code != 200:
                    err_detail = f"HTTP {resp.status_code}"
                    try:
                        err_json = resp.json().get("error") or {}
                        parts_err = [p for p in (err_json.get("status"), err_json.get("message")) if p]
                        if parts_err:
                            err_detail = f"HTTP {resp.status_code}: {' - '.join(parts_err)}"
                    except Exception:
                        pass
                    raise RuntimeError(f"{model_name} failed ({err_detail})")

                resp_json = resp.json()
                candidates = resp_json.get("candidates") or []
                if candidates:
                    parts = (candidates[0].get("content") or {}).get("parts") or []
                    reply_text = "".join(p.get("text", "") for p in parts if isinstance(p, dict)).strip()
                    if reply_text:
                        return reply_text, model_name
                raise RuntimeError(f"{model_name} returned an empty response")

            if genai and genai_types:
                client = genai.Client(api_key=api_key)
                prompt_text = "\n".join(
                    f"{c['role']}: {c['parts'][0]['text']}" for c in contents
                )
                response = client.models.generate_content(
                    model=model_name,
                    contents=prompt_text,
                    config=genai_types.GenerateContentConfig(
                        system_instruction=system_instruction,
                        max_output_tokens=1200,
                    ),
                )
                reply_text = (response.text or "").strip()
                if reply_text:
                    return reply_text, model_name
                raise RuntimeError(f"{model_name} returned an empty response")

            raise RuntimeError("No Gemini HTTP client or SDK installed on server")
        except Exception as e:
            last_error = _sanitize_error_reason(e, api_key)
            print(f"ERP AI Assistant Gemini Error ({model_name}): {last_error}")

    raise RuntimeError(last_error or "Gemini classification failed")


def _call_erp_ai_gemini_multimodal(
    api_key,
    system_instruction,
    prompt_text,
    media_bytes,
    mime_type,
    max_output_tokens=2048,
):
    """Invoke Gemini multimodal model with inline image/audio bytes and text instruction."""
    if not media_bytes:
        raise RuntimeError("Empty media payload")
    b64_data = base64.b64encode(media_bytes).decode("ascii")
    clean_mime = str(mime_type or "application/octet-stream").split(";")[0].strip() or "application/octet-stream"
    last_error = None

    for model_name in (PRIMARY_GEMINI_MODEL, FALLBACK_GEMINI_MODEL):
        try:
            if requests is not None:
                url = f"https://generativelanguage.googleapis.com/v1beta/models/{model_name}:generateContent"
                payload = {
                    "system_instruction": {"parts": [{"text": system_instruction}]},
                    "contents": [
                        {
                            "role": "user",
                            "parts": [
                                {"inline_data": {"mime_type": clean_mime, "data": b64_data}},
                                {"text": prompt_text},
                            ],
                        }
                    ],
                    "generationConfig": {
                        "maxOutputTokens": max_output_tokens,
                        "temperature": 0.1,
                    },
                }
                resp = requests.post(
                    url,
                    headers={
                        "Content-Type": "application/json",
                        "x-goog-api-key": api_key,
                    },
                    json=payload,
                    timeout=35,
                )
                if resp.status_code != 200:
                    err_detail = f"HTTP {resp.status_code}"
                    try:
                        err_json = resp.json().get("error") or {}
                        parts_err = [p for p in (err_json.get("status"), err_json.get("message")) if p]
                        if parts_err:
                            err_detail = f"HTTP {resp.status_code}: {' - '.join(parts_err)}"
                    except Exception:
                        pass
                    raise RuntimeError(f"{model_name} failed ({err_detail})")

                resp_json = resp.json()
                candidates = resp_json.get("candidates") or []
                if candidates:
                    parts = (candidates[0].get("content") or {}).get("parts") or []
                    reply_text = "".join(p.get("text", "") for p in parts if isinstance(p, dict)).strip()
                    if reply_text:
                        return reply_text, model_name
                raise RuntimeError(f"{model_name} returned an empty response")

            if genai and genai_types:
                client = genai.Client(api_key=api_key)
                response = client.models.generate_content(
                    model=model_name,
                    contents=[
                        genai_types.Part.from_bytes(data=media_bytes, mime_type=clean_mime),
                        prompt_text,
                    ],
                    config=genai_types.GenerateContentConfig(
                        system_instruction=system_instruction,
                        max_output_tokens=max_output_tokens,
                    ),
                )
                reply_text = (response.text or "").strip()
                if reply_text:
                    return reply_text, model_name
                raise RuntimeError(f"{model_name} returned an empty response")

            raise RuntimeError("No Gemini HTTP client or SDK installed on server")
        except Exception as e:
            last_error = _sanitize_error_reason(e, api_key)
            print(f"ERP AI Multimodal Error ({model_name}): {last_error}")

    raise RuntimeError(last_error or "Gemini multimodal request failed")


def _ai_build_live_context_summary(user):
    """Build compact live class/section & notice titles summary for Gemini planning."""
    role = user.get("role", "teacher")
    sections_summary = "Unavailable"
    notices_summary = "None"

    try:
        students = _load_erp_collection("erp_students", ERP_STUDENTS_TMP_FILE)
        pair_counts = {}
        for s in students:
            if s.get("status", "Active") != "Active":
                continue
            if role == "teacher" and _check_teacher_class_access(user, s.get("grade"), s.get("section")):
                continue
            key = f"{s.get('grade', '')} - {str(s.get('section') or 'A').upper()}"
            pair_counts[key] = pair_counts.get(key, 0) + 1
        if pair_counts:
            sections_summary = ", ".join(f"{k} ({v})" for k, v in sorted(pair_counts.items())[:25])
    except Exception:
        pass

    try:
        notices = load_notices()
        if notices:
            notices_summary = " | ".join(
                f"{idx}. [{n.get('date', '')} | {n.get('category', 'CIRCULAR')}] {n.get('title', '')}"
                for idx, n in enumerate(notices[:12], start=1)
            )
    except Exception:
        pass

    return sections_summary, notices_summary


def _ai_build_system_instruction(user, today_ist):
    try:
        today_dt = datetime.datetime.strptime(today_ist, "%Y-%m-%d")
        yesterday_ist = (today_dt - datetime.timedelta(days=1)).strftime("%Y-%m-%d")
        tomorrow_ist = (today_dt + datetime.timedelta(days=1)).strftime("%Y-%m-%d")
    except ValueError:
        yesterday_ist = today_ist
        tomorrow_ist = today_ist

    role = user.get("role", "teacher")
    scope_desc = (
        "FULL SCHOOL-WIDE ACCESS (Principal / Admin)"
        if role == "principal"
        else f"STRICTLY SCOPED TEACHER ({_ai_teacher_scope_label(user)})"
    )
    sections_summary, notices_summary = _ai_build_live_context_summary(user)

    return (
        "You are the ERP AI Command & Data Planner for Vijaya Bharathi English Medium High School.\n"
        "You understand English, Telugu (తెలుగు), and Tenglish (Romanized Telugu like 'ee roju attendance entha', 'raju absent pettu', 'prathi student ki 40,000 fee pettu', '10th motham ki holiday pettu', '10th C and D andariki gender female pettu').\n"
        f"Current User Role: {role} | Access Scope: {scope_desc}\n"
        f"Today (IST): {today_ist} | Yesterday: {yesterday_ist} | Tomorrow: {tomorrow_ist} | Current Month: {today_ist[:7]}\n"
        f"Active Classes & Sections (with student counts): {sections_summary}\n"
        f"Current Live Notices (1-based index): {notices_summary}\n"
        f"Valid Classes: {', '.join(VALID_CLASSES)}\n"
        "Valid Sections: A, B, C, D\n"
        f"Valid Exams: {', '.join(DEFAULT_EXAM_NAMES)}\n"
        f"Valid Subjects: {', '.join(BASE_EXAM_SUBJECTS)}, IIT (Class 6-9 Sec D only)\n"
        "Valid Notice Categories: CIRCULAR, HOLIDAY, EVENT, URGENT, EXAM\n"
        "Valid Fee Heads: Tuition Fee, IIT Fee, Term 1 Fee, Term 2 Fee, Term 3 Fee, Transport Fee, Exam Fee, Books & Uniform, Other\n"
        "Valid Payment Modes: Cash, UPI, Bank Transfer, Cheque\n\n"
        "CRITICAL RULES:\n"
        "1. Output ONLY a single valid JSON object. No markdown fences, no commentary outside JSON.\n"
        "2. NEVER invent numbers, student names, marks, or fee balances—only classify the intent and extract structured parameters.\n"
        "3. NEVER guess or default 'section' to 'A' or 'grade' to any class if the user did not mention it! Leave 'grade' and 'section' as empty strings \"\" whenever omitted so the backend searches ALL permitted classes and sections.\n"
        "4. Default 'date' to Today (IST) whenever the user does not specify a date. Support date ranges via date_from / date_to.\n"
        "5. If user is 'teacher' and asks to modify fees, notices, student profiles, seats/vacancies, admissions, teachers, website settings, or read/write ANY class/section outside their assigned scope, set intent='forbidden' with 'I am unable to do that because ...' in 'reply'.\n"
        "6. If user is greeting or asking what you can do, set intent='chat'.\n"
        "7. NEVER loop with the same clarifying question! Always merge follow-up replies (e.g. 'All students of 10th', 'Remove that number and keep empty') with recent history.\n"
        "8. Read query_type values:\n"
        "   attendance_today, attendance_summary, attendance_below_threshold, attendance_student,\n"
        "   marks_summary, marks_student, fees_summary, fees_pending, fees_student,\n"
        "   class_strength, student_lookup, student_filter, list_notices,\n"
        "   seat_availability, list_admission_requests, teachers_list, memories_list, messages_list, school_overview.\n"
        "   IMPORTANT:\n"
        "   - Use 'class_strength' whenever asking for student counts per class, per section, class-wise strength, or section-wise count.\n"
        "   - Use 'list_admission_requests' when asking about admission requests, applications, pending admissions, or who applied.\n"
        "   - Use 'seat_availability' ONLY when asking about seats, vacancies, open seats, house full, or admissions open/closed status.\n"
        "   - ONLY use 'school_overview' when the user explicitly asks for a general school overview!\n"
        "9. Write action_type values (BOTH single & bulk supported via target_scope='single'|'multiple_named'|'section'|'class_all_sections'|'filtered'|'school_all'):\n"
        "   - Students: add_students, update_students (supports bulk updates, class promotion, transfers, clear_fields), delete_students\n"
        "   - Attendance/Holidays: mark_attendance, manage_holidays (add or holiday_remove=true across date_from..date_to), clear_attendance\n"
        "   - Marks: update_marks (single/bulk absolute score or score_delta like +2 grace marks), clear_marks\n"
        "   - Fees: set_fee_structure (fee_mode='set'|'add'|'reduce'|'clear' on total_fee/iit_fee/concession for ANY scope), record_fee_payment, edit_fee_receipt, delete_fee_receipt\n"
        "   - Notices: post_notice, edit_notice, delete_notice, delete_all_notices\n"
        "   - Admissions & Seats: manage_admissions (approve/reject/delete/enroll single or bulk), update_vacancies (single or bulk classes), toggle_admissions\n"
        "   - Teachers & Website: manage_teachers (create/update/activate/deactivate/delete single or bulk), manage_website_settings (settings, gallery memories, contact messages)\n"
        "10. Always normalize dates to YYYY-MM-DD, month to YYYY-MM, class to 'Class 1'..'Class 10'/'LKG'/'UKG', section to A/B/C/D.\n"
        "11. CLEARING OPTIONAL vs COMPULSORY FIELDS: Set params.clear_fields=[...]. Optional fields clear to \"\" via preview; compulsory fields cannot be cleared (set intent='write' so backend replies cleanly).\n\n"
        "JSON Schema:\n"
        "{\n"
        '  "intent": "read" | "write" | "clarify" | "chat" | "forbidden",\n'
        '  "query_type": "", "action_type": "",\n'
        '  "params": {\n'
        '    "target_scope": "", "target_students": [], "section_pairs": [], "roll_range": null,\n'
        '    "filter_gender": "", "filter_missing_phone": false, "filter_pending_fees": false, "filter_iit": false,\n'
        '    "grade": "", "section": "", "date": "", "date_from": "", "date_to": "", "month": "", "all_time": false, "threshold": 75,\n'
        '    "student_query": "", "admission_no": "", "roll_no": "", "phone": "", "gender": "", "missing_phone": false, "count_only": false,\n'
        '    "exam_name": "", "subject": "", "score_delta": null, "all_subjects": false,\n'
        '    "absent_students": [], "present_students": [], "mark_all_status": "",\n'
        '    "day_type": "working", "holiday_reason": "", "holiday_reason_explicit": false, "holiday_remove": false, "apply_all_classes": false,\n'
        '    "marks_updates": [{"student": "", "subject": "", "examScore": null, "internalScore": null, "score": null, "absent": false}],\n'
        '    "notice_title": "", "notice_description": "", "notice_category": "CIRCULAR", "notice_date": "", "notice_id": "", "notice_index": null, "notice_indices": [], "new_title": "", "notices_to_post": [],\n'
        '    "seats": null, "seat_status": "", "iit_total": null, "is_iit": false, "class_names": [],\n'
        '    "admissions_open": null, "admissions_closed_message": "",\n'
        '    "admission_action": "", "admission_id": "", "admission_filter": "",\n'
        '    "fee_mode": "set", "amount": null, "total_fee": null, "iit_fee": null, "concession": null, "fee_head": "Tuition Fee", "payment_mode": "Cash", "remarks": "", "receipt_no": "", "delete_receipt": false,\n'
        '    "student_name": "", "guardian_name": "", "birth_date": "", "address": "", "promote_grade": "", "promote_section": "", "students_to_add": [],\n'
        '    "student_updates": {}, "clear_fields": [],\n'
        '    "teacher_action": "", "teacher_username": "", "teacher_name": "", "teacher_password": "", "teacher_title": "", "teacher_grade": "", "teacher_section": "", "teacher_scope": "single",\n'
        '    "website_setting_key": "", "website_setting_value": null, "memory_action": "", "memory_id": "", "message_action": "", "message_id": ""\n'
        "  },\n"
        '  "reply": "", "suggested_followups": []\n'
        "}"
    )


def _ai_fallback_plan(message, user, today_ist, history=None, _depth=0):
    raw = str(message or "").strip()
    low_clean = re.sub(r"(?<=\d),(?=\d)", "", raw).lower()
    low = low_clean
    raw_num_clean = re.sub(r"(?<=\d),(?=\d)", "", raw)
    role = user.get("role", "teacher")
    is_clear_req = _ai_is_clear_intent(raw)
    hist_ctx = _ai_resolve_context_from_history(history)

    try:
        today_dt = datetime.datetime.strptime(today_ist, "%Y-%m-%d")
        yesterday_ist = (today_dt - datetime.timedelta(days=1)).strftime("%Y-%m-%d")
        tomorrow_ist = (today_dt + datetime.timedelta(days=1)).strftime("%Y-%m-%d")
    except ValueError:
        yesterday_ist = today_ist
        tomorrow_ist = today_ist

    date_list = _ai_parse_date_range(raw, default_date=today_ist)
    date_val = date_list[0]
    date_from = date_list[0] if len(date_list) > 1 or re.search(r"\b(\d{4}-\d{2}-\d{2}|\d{1,2}\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec))", low) else ""
    date_to = date_list[-1] if len(date_list) > 1 else ""
    if any(k in low for k in ("yesterday", "ninna", "నిన్న")):
        date_val = yesterday_ist
    elif any(k in low for k in ("tomorrow", "repu", "రేపు")):
        date_val = tomorrow_ist

    grade, section = _ai_extract_grade_section_from_text(raw)
    section_pairs = _ai_extract_section_pairs(raw)
    roll_range = _ai_parse_roll_range(raw)
    adm_m = re.search(r"\b(VBHS[-_][A-Za-z0-9-]+|VBHS\d+[A-Za-z0-9-]*)\b", raw, re.IGNORECASE)
    adm_no = adm_m.group(1).upper() if adm_m else ""

    # Follow-up pure-scope reply (e.g., "All students of 10th", "10th A", "Whole school") after a pending command
    action_words = (
        "add", "set", "update", "change", "edit", "modify", "reduce", "deduct", "clear", "reset", "remove", "delete",
        "mark", "post", "publish", "approve", "reject", "enroll", "sync", "create", "activate", "deactivate",
        "promote", "transfer", "collect", "record", "pay", "paid", "give", "pettu", "teesey", "show", "list", "find", "what", "how",
    )
    has_scope_token = bool(
        grade or section or section_pairs or roll_range
        or any(k in low for k in ("all student", "every student", "whole school", "entire school", "all class", "girls", "boys", "pending"))
    )
    if (
        _depth == 0
        and has_scope_token
        and not any(re.search(rf"\b{w}\b", low) for w in action_words)
        and hist_ctx.get("last_user_command")
    ):
        prev_cmd = re.sub(r"\b(?:for\s+)?(?:each|every|all)\s+students?\b", "", hist_ctx["last_user_command"], flags=re.IGNORECASE).strip()
        return _ai_fallback_plan(f"{prev_cmd} for {raw}", user, today_ist, history=None, _depth=1)

    exam_name = ""
    exam_m = re.search(r"\b(FA[- ]?[1-4]|SA[- ]?[1-2])\b", raw, re.IGNORECASE)
    if exam_m:
        tok = exam_m.group(1).upper().replace(" ", "")
        if "-" not in tok:
            tok = f"{tok[:2]}-{tok[2:]}"
        exam_name = tok

    subject = ""
    for subj in list(BASE_EXAM_SUBJECTS) + ["IIT"]:
        if subj.lower() in low:
            subject = subj
            break
    if not subject and any(w in low for w in ("math", "maths")):
        subject = "Mathematics"
    elif not subject and "social" in low:
        subject = "Social Studies"
    elif not subject and "bio" in low:
        subject = "Biology"
    elif not subject and "phy" in low:
        subject = "Physics"

    params = {
        "target_scope": "",
        "target_students": [],
        "section_pairs": [list(p) for p in section_pairs],
        "roll_range": list(roll_range) if roll_range else None,
        "filter_gender": "Female" if any(k in low for k in ("all girls", "girls in", "female students")) else ("Male" if any(k in low for k in ("all boys", "boys in", "male students")) else ""),
        "filter_missing_phone": any(k in low for k in ("missing phone", "without phone", "no phone")),
        "filter_pending_fees": any(k in low for k in ("pending fee", "pending fees", "with dues", "unpaid fees")),
        "filter_iit": any(k in low for k in ("iit track students", "iit students", "iit foundation students")),
        "grade": grade,
        "section": section,
        "date": date_val,
        "date_from": date_from or date_val,
        "date_to": date_to,
        "month": today_ist[:7],
        "all_time": any(k in low for k in ("all time", "overall", "academic year")),
        "threshold": 75,
        "student_query": "",
        "admission_no": adm_no,
        "roll_no": "",
        "phone": "",
        "gender": "",
        "missing_phone": False,
        "count_only": False,
        "exam_name": exam_name or "FA-1",
        "subject": subject,
        "score_delta": None,
        "all_subjects": "all subjects" in low or "every subject" in low,
        "absent_students": [],
        "present_students": [],
        "mark_all_status": "",
        "day_type": "working",
        "holiday_reason": "",
        "holiday_remove": False,
        "apply_all_classes": any(k in low for k in ("all class", "whole school", "entire school", "all school", "school holiday", "prathi class", "school motham")),
        "marks_updates": [],
        "notice_title": "",
        "notice_description": "",
        "notice_category": "CIRCULAR",
        "notice_date": date_val,
        "notice_id": "",
        "notice_index": None,
        "notice_indices": [],
        "new_title": "",
        "notices_to_post": [],
        "seats": None,
        "seat_status": "",
        "iit_total": None,
        "is_iit": "iit" in low,
        "class_names": [p[0] for p in section_pairs if p[0]],
        "admissions_open": None,
        "admissions_closed_message": "",
        "admission_action": "",
        "admission_id": "",
        "admission_filter": "",
        "fee_mode": "set",
        "amount": None,
        "total_fee": None,
        "iit_fee": None,
        "concession": None,
        "fee_head": "IIT Fee" if "iit fee" in low else ("Term 1 Fee" if "term 1" in low else ("Term 2 Fee" if "term 2" in low else ("Term 3 Fee" if "term 3" in low else ("Transport Fee" if "transport" in low else ("Exam Fee" if "exam fee" in low else "Tuition Fee"))))),
        "payment_mode": "UPI" if "upi" in low else ("Bank Transfer" if "bank" in low else ("Cheque" if "cheque" in low else "Cash")),
        "remarks": "",
        "receipt_no": "",
        "delete_receipt": False,
        "student_name": "",
        "guardian_name": "",
        "birth_date": "",
        "address": "",
        "promote_grade": "",
        "promote_section": "",
        "students_to_add": [],
        "student_updates": {},
        "clear_fields": [],
        "teacher_action": "",
        "teacher_username": "",
        "teacher_name": "",
        "teacher_password": "",
        "teacher_title": "",
        "teacher_grade": "",
        "teacher_section": "",
        "teacher_scope": "single",
        "website_setting_key": "",
        "website_setting_value": None,
        "memory_action": "",
        "memory_id": "",
        "message_action": "",
        "message_id": "",
    }

    roll_single_m = re.search(r"\broll\s*(?:no\.?|number)?\s*[:#]?\s*(\d{1,3})\b(?!\s*(?:to|-|–)\s*\d)", low)
    if roll_single_m and not roll_range:
        params["roll_no"] = roll_single_m.group(1)

    # Check greetings
    if re.match(r"^(hi|hello|hey|namaste|namaskaram|good morning|good afternoon|good evening|help|what can you do)\b", low):
        return {
            "intent": "chat",
            "query_type": "",
            "action_type": "",
            "params": params,
            "reply": (
                f"Hello {user.get('name', '')}! I am your {'Principal Copilot' if role == 'principal' else 'Teacher Assistant'}. "
                "Ask questions or run single & bulk updates across students, attendance, marks, fees, notices, seats, admissions, and teachers in English, Telugu, or Tenglish."
            ).strip(),
            "suggested_followups": (
                ["Today's attendance", "List all notices", "Class-wise pending fees", "List all teachers"]
                if role == "principal"
                else ["Today's attendance in my class", "Students below 75% in my class", "Mark my section present today"]
            ),
        }

    # Teachers / Staff Read & Write (Principal only)
    if any(k in low for k in ("teacher", "teachers", "staff account", "staff login")):
        if any(k in low for k in ("list", "show", "view", "who are", "all teachers", "staff list")) and not any(
            k in low for k in ("create", "add", "update", "edit", "reassign", "change", "reset", "deactivate", "activate", "delete", "remove")
        ):
            return {"intent": "read", "query_type": "teachers_list", "action_type": "", "params": params, "reply": "", "suggested_followups": []}

        if any(k in low for k in ("create", "add", "new", "deactivate", "activate", "enable", "disable", "delete", "remove", "reset", "reassign", "update", "edit", "change")):
            t_act = "update"
            if any(k in low for k in ("create", "add", "new")) and not any(k in low for k in ("reassign", "update", "edit")):
                t_act = "create"
            elif "deactivate" in low or "disable" in low:
                t_act = "deactivate"
            elif "activate" in low or "enable" in low:
                t_act = "activate"
            elif "delete" in low or "remove" in low:
                t_act = "delete"
            params["teacher_action"] = t_act
            params["teacher_scope"] = "all" if any(k in low for k in ("all teacher", "every teacher", "all staff")) else "single"
            uname_m = re.search(r"\busername\s*[:=]?\s*([a-z0-9._-]{2,40})", low)
            if uname_m:
                params["teacher_username"] = uname_m.group(1)
            pw_m = re.search(r"\bpassword\s*(?:to|as|=|:)?\s*([^\s,;]{3,40})", raw, re.IGNORECASE)
            if pw_m:
                params["teacher_password"] = pw_m.group(1)
            name_m = re.search(r"\bteacher\s+([A-Za-z][A-Za-z\s.]{1,40}?)(?=\s+(?:username|password|to|for|in|as|class|grade|section|active|inactive|status|,)|$)", raw, re.IGNORECASE)
            if name_m and name_m.group(1).strip().lower() not in ("account", "accounts", "login", "logins", "password"):
                tok = name_m.group(1).strip(" ,.-")
                if not params["teacher_username"] and re.fullmatch(r"[a-z0-9._-]{2,40}", tok.lower()) and " " not in tok:
                    params["teacher_username"] = tok.lower()
                params["teacher_name"] = tok
            if "all classes" in low:
                params["teacher_grade"] = "ALL"
            elif grade:
                params["teacher_grade"] = grade
            if "all sections" in low:
                params["teacher_section"] = "ALL"
            elif section:
                params["teacher_section"] = section
            return {"intent": "write", "query_type": "", "action_type": "manage_teachers", "params": params, "reply": "", "suggested_followups": []}

    # Admissions Toggle (Open/Close) & Applications (Approve/Reject/Enroll/Delete)
    if "admission" in low and any(k in low for k in ("close", "stop", "disable", "open", "enable", "start", "reopen", "toggle", "bandh")) and not any(
        k in low for k in ("application", "applicant", "pending", "approve", "reject", "sync", "enroll", "adm-", "req-")
    ):
        is_close = any(k in low for k in ("close", "stop", "disable", "bandh"))
        params["admissions_open"] = not is_close
        msg_m = re.search(r"(?:message|banner)\s*[:=to]+\s*(.+)$", raw, re.IGNORECASE)
        if msg_m:
            params["admissions_closed_message"] = msg_m.group(1).strip()
        return {"intent": "write", "query_type": "", "action_type": "toggle_admissions", "params": params, "reply": "", "suggested_followups": []}

    if any(k in low for k in ("admission", "admissions", "applicant", "applicants", "application", "applications", "who applied")):
        if any(k in low for k in ("approve", "reject", "re-upload", "reupload", "enroll", "sync", "delete", "remove")):
            if "approve" in low:
                params["admission_action"] = "approve"
            elif "reject" in low or "re-upload" in low or "reupload" in low:
                params["admission_action"] = "reject"
            elif "enroll" in low or "sync" in low:
                params["admission_action"] = "enroll"
            elif "delete" in low or "remove" in low:
                params["admission_action"] = "delete"
            id_m = re.search(r"\b(ADM[-_]?[A-Za-z0-9-]+|VBHS[-_][A-Za-z0-9-]+)\b", raw, re.IGNORECASE)
            if id_m:
                params["admission_id"] = id_m.group(1).upper()
            if "all pending" in low:
                params["admission_filter"] = "pending"
            elif "all approved" in low:
                params["admission_filter"] = "approved"
            elif any(k in low for k in ("all admission", "every admission")):
                params["admission_filter"] = "all"
            return {"intent": "write", "query_type": "", "action_type": "manage_admissions", "params": params, "reply": "", "suggested_followups": []}
        if (
            any(k in low for k in (
                "admission request", "admission requests", "pending admission", "pending admissions",
                "who applied", "applications", "application", "applicant", "applicants",
            ))
            or (
                any(k in low for k in ("admission", "admissions"))
                and any(k in low for k in ("request", "requests", "list", "show", "view", "pending", "applied"))
            )
        ):
            return {"intent": "read", "query_type": "list_admission_requests", "action_type": "", "params": params, "reply": "", "suggested_followups": []}

    # Gallery Memories & Contact Messages & Website Settings
    if any(k in low for k in ("memory", "memories", "gallery")):
        if any(k in low for k in ("approve", "reject", "decline", "delete", "remove", "enable", "disable", "auto")):
            if "auto" in low or "setting" in low or "public gallery" in low:
                params["website_setting_key"] = "approvePublicGalleryPosts"
                params["website_setting_value"] = not any(k in low for k in ("disable", "off", "stop", "false"))
                return {"intent": "write", "query_type": "", "action_type": "manage_website_settings", "params": params, "reply": "", "suggested_followups": []}
            params["memory_action"] = "approved" if "approve" in low else ("rejected" if any(k in low for k in ("reject", "decline")) else "delete")
            id_m = re.search(r"\b(mem[-_][A-Za-z0-9-]+)\b", raw, re.IGNORECASE)
            if id_m:
                params["memory_id"] = id_m.group(1)
            elif any(k in low for k in ("all pending", "all memor")):
                params["memory_id"] = "ALL_PENDING" if "pending" in low else "ALL"
            return {"intent": "write", "query_type": "", "action_type": "manage_website_settings", "params": params, "reply": "", "suggested_followups": []}
        return {"intent": "read", "query_type": "memories_list", "action_type": "", "params": params, "reply": "", "suggested_followups": []}

    if any(k in low for k in ("website message", "contact message", "inbox message")) or (
        "message" in low and any(k in low for k in ("website", "contact", "inbox"))
    ):
        if any(k in low for k in ("delete", "remove", "clear")):
            params["message_action"] = "delete"
            id_m = re.search(r"\b(msg[-_][A-Za-z0-9-]+)\b", raw, re.IGNORECASE)
            params["message_id"] = id_m.group(1) if id_m else ("ALL" if any(k in low for k in ("all", "clear")) else "")
            return {"intent": "write", "query_type": "", "action_type": "manage_website_settings", "params": params, "reply": "", "suggested_followups": []}
        return {"intent": "read", "query_type": "messages_list", "action_type": "", "params": params, "reply": "", "suggested_followups": []}

    if any(k in low for k in ("website setting", "school setting", "app setting", "school phone", "closed message", "admissions message")):
        if any(k in low for k in ("update", "change", "modify", "edit", "set", "enable", "disable")):
            if "phone" in low:
                ph_m = re.search(r"\b(\+?91[\s-]?)?([6-9]\d{9})\b", raw)
                params["website_setting_key"] = "schoolPhone"
                params["website_setting_value"] = ph_m.group(2) if ph_m else ""
            elif "message" in low:
                val_m = re.search(r"(?:to|as|:)\s*(.+)$", raw, re.IGNORECASE)
                params["website_setting_key"] = "admissions_closed_message"
                params["website_setting_value"] = val_m.group(1).strip() if val_m else ""
            return {"intent": "write", "query_type": "", "action_type": "manage_website_settings", "params": params, "reply": "", "suggested_followups": []}

    # Delete ALL Notices
    if (
        any(k in low for k in ("notice", "notices", "circular", "circulars"))
        and any(k in low for k in ("delete all", "remove all", "clear all", "clear notices", "delete every", "wipe notices"))
    ):
        return {"intent": "write", "query_type": "", "action_type": "delete_all_notices", "params": params, "reply": "", "suggested_followups": []}

    # Clear/Edit Notice field
    if (
        is_clear_req
        and any(k in low for k in ("notice", "circular"))
        and any(k in low for k in ("description", "message", "content", "body", "details", "title", "date", "category"))
        and not any(k in low for k in ("delete all", "remove all", "clear all", "clear notices", "wipe notices"))
    ):
        ncf = []
        if any(k in low for k in ("description", "message", "content", "body", "details")):
            ncf.append("description")
        if "title" in low:
            ncf.append("title")
        if "date" in low:
            ncf.append("date")
        if "category" in low:
            ncf.append("category")
        params["clear_fields"] = ncf
        idx_m = re.search(r"\b(?:notice|circular)\s*#?\s*(\d+)\b", raw, re.IGNORECASE)
        if idx_m:
            params["notice_index"] = int(idx_m.group(1))
        q_title = re.search(r"['\"]([^'\"]{2,80})['\"]", raw)
        if q_title:
            params["notice_title"] = q_title.group(1).strip()
        elif not idx_m and hist_ctx.get("notice_title"):
            params["notice_title"] = hist_ctx["notice_title"]
        return {"intent": "write", "query_type": "", "action_type": "edit_notice", "params": params, "reply": "", "suggested_followups": []}

    # Edit Notice
    if any(k in low for k in ("notice", "circular")) and any(k in low for k in ("edit", "update", "change", "modify")):
        idx_m = re.search(r"\b(?:notice|circular)\s*#?\s*(\d+)\b", raw, re.IGNORECASE)
        if idx_m:
            params["notice_index"] = int(idx_m.group(1))
        if ":" in raw:
            left, right = raw.split(":", 1)
            if not idx_m:
                kw = re.sub(r"^.*?\b(?:edit|update|change|modify)\s+(?:the\s+)?(?:notice|circular)\b", "", left, flags=re.IGNORECASE).strip(" :-\"'")
                if kw:
                    params["notice_title"] = kw
            parts = [p.strip() for p in re.split(r"\s*[-–|]\s*", right.strip(), maxsplit=1) if p.strip()]
            if len(parts) > 1:
                params["new_title"] = parts[0][:80]
                params["notice_description"] = parts[1]
            elif parts:
                params["notice_description"] = parts[0]
        else:
            to_m = re.search(r"\b(?:edit|update|change|modify)\s+(?:the\s+)?(?:notice|circular)\s+(.+?)\s+(?:to|with)\s+(.+)$", raw, re.IGNORECASE)
            if to_m:
                target_tok = to_m.group(1).strip(" #\"'")
                if target_tok.isdigit():
                    params["notice_index"] = int(target_tok)
                else:
                    params["notice_title"] = target_tok
                params["notice_description"] = to_m.group(2).strip()
            elif not idx_m:
                kw = re.sub(r"^.*?\b(?:edit|update|change|modify)\s+(?:the\s+)?(?:notice|circular)\b", "", raw, flags=re.IGNORECASE).strip(" :-\"'")
                if kw:
                    params["notice_title"] = kw
        return {"intent": "write", "query_type": "", "action_type": "edit_notice", "params": params, "reply": "", "suggested_followups": []}

    # Delete Notice (single or multiple)
    if any(k in low for k in ("notice", "notices", "circular", "circulars")) and any(k in low for k in ("delete", "remove")):
        after_kw = re.sub(r"^.*?\b(?:delete|remove)\s+(?:the\s+)?(?:notices?|circulars?)\b[:\-\s]*", "", raw, flags=re.IGNORECASE).strip()
        idx_nums = [int(n) for n in re.findall(r"\b(\d+)\b", after_kw)] if after_kw and re.fullmatch(r"[\d\s,#and]+", after_kw, re.IGNORECASE) else []
        if idx_nums:
            params["notice_indices"] = idx_nums
            if len(idx_nums) == 1:
                params["notice_index"] = idx_nums[0]
        else:
            params["notice_title"] = after_kw.strip(" \"'")
        return {"intent": "write", "query_type": "", "action_type": "delete_notice", "params": params, "reply": "", "suggested_followups": []}

    # Post Notice (single or multiple separated by ';' or newlines)
    if any(k in low for k in ("notice", "notices", "circular", "circulars")) and any(k in low for k in ("post", "publish", "add", "create", "issue", "send", "pettu", "veyyi")):
        cat = "CIRCULAR"
        if "holiday" in low or "selavu" in low:
            cat = "HOLIDAY"
        elif "exam" in low:
            cat = "EXAM"
        elif "urgent" in low:
            cat = "URGENT"
        elif "event" in low:
            cat = "EVENT"
        params["notice_category"] = cat
        body = ""
        if ":" in raw:
            body = raw.split(":", 1)[1].strip()
        elif not re.match(r"^(?:post|publish|add|create)\s+(?:a\s+)?(?:holiday\s+)?(?:notices?|circulars?)\.?$", low):
            cleaned = re.sub(r"\b(?:post|publish|add|create|issue|a|an|new|holiday|exam|urgent|event|notices?|circulars?|please)\b", " ", raw, flags=re.IGNORECASE)
            cleaned = re.sub(r"\s+", " ", cleaned).strip(" :-")
            if len(cleaned) >= 4:
                body = cleaned
        if body:
            multi_items = [b.strip() for b in re.split(r"\s*;\s*|\n+", body) if b.strip()]
            if len(multi_items) > 1:
                params["notices_to_post"] = [
                    {
                        "title": [p.strip() for p in re.split(r"\s*[-–|]\s*", item, maxsplit=1)][0][:80],
                        "description": ([p.strip() for p in re.split(r"\s*[-–|]\s*", item, maxsplit=1)][1] if len(re.split(r"\s*[-–|]\s*", item, maxsplit=1)) > 1 else item),
                        "category": cat,
                        "date": date_val,
                    }
                    for item in multi_items
                ]
            else:
                parts = [p.strip() for p in re.split(r"\s*[-–|]\s*", body, maxsplit=1) if p.strip()]
                params["notice_title"] = parts[0][:80]
                params["notice_description"] = parts[1] if len(parts) > 1 else parts[0]
        return {"intent": "write", "query_type": "", "action_type": "post_notice", "params": params, "reply": "", "suggested_followups": []}

    # Seat / vacancy updates (single OR bulk across classes)
    if any(k in low for k in ("seat", "seats", "vacancy", "vacancies")) and any(k in low for k in ("set", "update", "change", "make", "increase", "decrease", "pettu", "clear", "remove", "erase", "empty", "blank", "house full", "filling fast")):
        if is_clear_req and not any(w in low for w in ("0", "zero")):
            params["clear_fields"] = ["seats"]
            return {"intent": "write", "query_type": "", "action_type": "update_vacancies", "params": params, "reply": "", "suggested_followups": []}
        nums = [int(n) for n in re.findall(r"(?<!class\s)(?<!grade\s)\b(\d+)\b(?!\s*(?:st|nd|rd|th))", low_clean)]
        if nums:
            val = nums[-1]
            if params["is_iit"]:
                params["iit_total"] = val
            else:
                params["seats"] = val
        if "house full" in low:
            params["seat_status"] = "House Full"
            if params["seats"] is None:
                params["seats"] = 0
        elif "filling fast" in low:
            params["seat_status"] = "Seats Filling Fast"
        if params["apply_all_classes"]:
            params["class_names"] = list(VALID_CLASSES)
        return {"intent": "write", "query_type": "", "action_type": "update_vacancies", "params": params, "reply": "", "suggested_followups": []}

    # Fee payments, receipts, and Single/Bulk fee structure ("Add 40,000 for each student as fee", "Set 40,000 fee for 10th")
    rcp_m = re.search(r"\b(VBHS-RCP-\d+-\d+|RCP[-_]?[A-Za-z0-9-]+)\b", raw, re.IGNORECASE)
    if rcp_m:
        params["receipt_no"] = rcp_m.group(1).upper()

    fee_write_verbs = (
        "collect", "record", "pay", "paid", "add", "receive",
        "set", "update", "modify", "edit", "change", "delete", "remove",
        "waive", "adjust", "reduce", "deduct", "reset", "pettu", "clear", "erase", "empty", "blank",
    )
    if (
        any(k in low for k in ("fee", "fees", "payment", "receipt", "receipts", "tuition", "concession"))
        and (
            any(k in low for k in fee_write_verbs)
            or (
                any(k in low for k in ("structure", "concession", "discount"))
                and not any(k in low for k in ("what", "show", "view", "check", "list", "how much"))
            )
        )
    ):
        if is_clear_req and not any(k in low for k in ("reset", "0", "receipt")):
            fcf = []
            if any(k in low for k in ("remark", "remarks", "note", "notes")):
                fcf.append("remarks")
            if any(k in low for k in ("concession", "discount")):
                fcf.append("concession")
            if any(k in low for k in ("amount", "total fee", "total", "fee")):
                fcf.append("amount" if params["receipt_no"] or "receipt" in low else "totalFee")
            if any(k in low for k in ("fee head", "head")):
                fcf.append("feeHead")
            if any(k in low for k in ("mode", "payment mode")):
                fcf.append("paymentMode")
            if "date" in low:
                fcf.append("date")
            if fcf:
                params["clear_fields"] = fcf
                if not params["receipt_no"] and hist_ctx.get("receipt_no"):
                    params["receipt_no"] = hist_ctx["receipt_no"]
                if not params["admission_no"] and not params["student_query"]:
                    params["admission_no"] = hist_ctx.get("admission_no", "")
                    params["student_query"] = hist_ctx.get("student_query", "")
                return {"intent": "write", "query_type": "", "action_type": "set_fee_structure" if "totalFee" in fcf or "concession" in fcf else "edit_fee_receipt", "params": params, "reply": "", "suggested_followups": []}

        # Extract number (handles "40,000", "40000", "₹40,000", "40k")
        amt_val = None
        m_amt = re.search(r"(?:₹|rs\.?\s*|amount\s+|to\s+|by\s+|paid\s+|add\s+|set\s+|reduce\s+|deduct\s+)(\d+(?:\.\d{1,2})?)(k)?\b", low_clean)
        if not m_amt:
            # Find standalone numeric token not part of class/roll/date/year
            for m_num in re.finditer(r"(?<!class\s)(?<!grade\s)(?<!roll\s)(?<!term\s)\b(\d{2,7}(?:\.\d{1,2})?)(k)?\b(?!\s*(?:st|nd|rd|th))", low_clean):
                if m_num.group(1) not in ("2024", "2025", "2026", "2027"):
                    m_amt = m_num
                    break
        if m_amt:
            amt_val = float(m_amt.group(1)) * (1000.0 if m_amt.group(2) else 1.0)
            params["amount"] = amt_val

        if not adm_no and not params["roll_no"] and not any(k in low for k in ("all student", "every student", "each student", "all class", "whole class", "whole school", "prathi student", "motham")):
            for_m = re.search(r"\bfor\s+([A-Za-z][A-Za-z0-9\s.#-]{1,40}?)(?:\s+(?:to|by|as|on|in|fee|payment)\b|$)", raw, re.IGNORECASE)
            if for_m:
                cand_f = for_m.group(1).strip()
                if not re.search(r"\b(?:each|every|all|class|grade|std|10|[1-9]|lkg|ukg)\b", cand_f, re.IGNORECASE):
                    params["student_query"] = cand_f

        is_receipt_del = any(k in low for k in ("delete", "remove", "void")) and ("receipt" in low or "payment" in low or bool(params["receipt_no"]))
        is_receipt_edit = (bool(params["receipt_no"]) or "receipt" in low) and any(k in low for k in ("edit", "update", "modify", "change"))
        is_payment = (
            any(k in low for k in ("collect", "record", "pay", "paid", "receive"))
            or any(k in low for k in ("term 1", "term 2", "term 3", "upi", "bank transfer", "cheque"))
        ) and not any(k in low for k in ("structure", "annual", "total fee", "expected fee", "concession", "reset fee", "as fee"))

        if is_receipt_del:
            params["delete_receipt"] = True
            return {"intent": "write", "query_type": "", "action_type": "delete_fee_receipt", "params": params, "reply": "", "suggested_followups": []}
        if is_receipt_edit:
            return {"intent": "write", "query_type": "", "action_type": "edit_fee_receipt", "params": params, "reply": "", "suggested_followups": []}
        if is_payment:
            return {"intent": "write", "query_type": "", "action_type": "record_fee_payment", "params": params, "reply": "", "suggested_followups": []}

        # Expected / annual / concession structure (single OR bulk!)
        if "reset" in low or ("clear" in low and ("fee" in low or "concession" in low)) or amt_val == 0:
            params["fee_mode"] = "clear"
        elif any(k in low for k in ("reduce", "deduct", "decrease", "minus", "subtract")):
            params["fee_mode"] = "reduce"
        elif any(k in low for k in ("add ", "increase", "extra", "plus")) and not any(k in low for k in ("set ", "to 0")):
            params["fee_mode"] = "add"
        else:
            params["fee_mode"] = "set"

        if "concession" in low or "waive" in low or "discount" in low:
            params["concession"] = amt_val
        elif "iit fee" in low:
            params["iit_fee"] = amt_val
        else:
            params["total_fee"] = amt_val
        return {"intent": "write", "query_type": "", "action_type": "set_fee_structure", "params": params, "reply": "", "suggested_followups": []}

    # Clear marks ("Clear FA-1 Maths marks for 10th A")
    if any(k in low for k in ("mark", "marks", "score")) and (any(k in low for k in ("clear", "reset", "wipe")) or is_clear_req):
        if any(k in low for k in ("keep empty", "leave empty", "make blank", "leave blank")):
            params["clear_fields"] = ["marks"]
            return {"intent": "write", "query_type": "", "action_type": "update_marks", "params": params, "reply": "", "suggested_followups": []}
        return {"intent": "write", "query_type": "", "action_type": "clear_marks", "params": params, "reply": "", "suggested_followups": []}

    # Update marks (single, multi-student, bulk class/section, or +grace delta)
    if (
        (any(k in low for k in ("mark", "marks", "score")) and any(k in low for k in ("set", "update", "enter", "change", "give", "add", "bonus", "grace", "increase", "reduce", "pettu", "to ")))
        or ("absent" in low and (exam_name or subject) and any(k in low for k in ("mark", "set", "enter", "update")))
    ):
        delta_m = re.search(r"(?:add|give|increase(?:\s+by)?|bonus|grace)\s*\+?(\d+(?:\.\d+)?)\b|\+(\d+(?:\.\d+)?)\s*(?:marks?|grace|bonus)", low)
        reduce_m = re.search(r"(?:reduce|deduct|subtract|minus)\s*(?:by\s+)?(\d+(?:\.\d+)?)\b", low)
        if delta_m:
            params["score_delta"] = float(delta_m.group(1) or delta_m.group(2))
            return {"intent": "write", "query_type": "", "action_type": "update_marks", "params": params, "reply": "", "suggested_followups": []}
        if reduce_m:
            params["score_delta"] = -float(reduce_m.group(1))
            return {"intent": "write", "query_type": "", "action_type": "update_marks", "params": params, "reply": "", "suggested_followups": []}

        score_m = re.search(r"\bto\s+(-?\d+(?:\.\d+)?)\b", low)
        stu_tok = adm_no
        if not stu_tok and not any(k in low for k in ("all student", "every student", "whole class", "entire class", "whole section", "all of")):
            for_m = re.search(r"\b(?:for|of)\s+([A-Za-z][A-Za-z0-9\s.#-]{0,40}?)(?:\s+to\b|\s+in\b|$)", raw, re.IGNORECASE)
            if for_m and not re.search(r"\b(?:class|grade|std|10|[1-9]|lkg|ukg|sec|section|roll\s+\d+\s+to)\b", for_m.group(1), re.IGNORECASE):
                stu_tok = for_m.group(1).strip()
        if not stu_tok and "absent" in low:
            abs_m = re.search(r"\b(?:mark|set)\s+([A-Za-z0-9][A-Za-z0-9\s.#-]{0,40}?)\s+absent\b", raw, re.IGNORECASE)
            if abs_m:
                stu_tok = abs_m.group(1).strip()
        if score_m or "absent" in low:
            params["marks_updates"] = [{
                "student": stu_tok,
                "subject": subject or "Mathematics",
                "score": None if "absent" in low else float(score_m.group(1)),
                "absent": "absent" in low,
            }]
        return {"intent": "write", "query_type": "", "action_type": "update_marks", "params": params, "reply": "", "suggested_followups": []}

    # Clear/Reset Attendance
    if "attendance" in low and any(k in low for k in ("clear", "reset", "delete", "remove", "wipe")):
        if any(k in low for k in ("keep empty", "leave empty", "leave blank")):
            params["clear_fields"] = ["attendance"]
            return {"intent": "write", "query_type": "", "action_type": "mark_attendance", "params": params, "reply": "", "suggested_followups": []}
        return {"intent": "write", "query_type": "", "action_type": "clear_attendance", "params": params, "reply": "", "suggested_followups": []}

    # Holidays (Add, Change Reason, or Remove / Revert to Working Day)
    if (
        (any(k in low for k in ("holiday", "holidays", "selavu")) and any(k in low for k in ("mark", "set", "declare", "add", "remove", "delete", "cancel", "clear", "change", "update", "rename", "undo", "pettu", "cheyyi", "chey", "teesey")))
        or (any(k in low for k in ("working day", "regular day")) and any(k in low for k in ("mark", "set", "make", "change", "revert", "back to")))
    ):
        params["day_type"] = "holiday"
        is_working_revert = any(k in low for k in ("working day", "regular day"))
        params["holiday_remove"] = is_working_revert or any(k in low for k in ("remove", "delete", "cancel", "clear", "undo", "teesey"))
        if role == "principal" and not grade and not section and not section_pairs:
            params["apply_all_classes"] = True
        reason_m = re.search(r"(?:reason(?:\s+to)?|for|due to|named?|to)\s*[:\s]+(.+)$", raw, re.IGNORECASE)
        if not params["holiday_remove"] and reason_m and not any(k in reason_m.group(1).lower() for k in ("all class", "whole school", "10th", "class ", "today", "tomorrow", "holiday")):
            params["holiday_reason"] = reason_m.group(1).strip(" .\"'")
            params["holiday_reason_explicit"] = True
        else:
            params["holiday_reason"] = "School Holiday"
            params["holiday_reason_explicit"] = False
        if not params["holiday_remove"] and any(k in low for k in ("change holiday reason", "update holiday reason")) and not params["holiday_reason_explicit"]:
            params["holiday_reason_missing"] = True
        return {"intent": "write", "query_type": "", "action_type": "manage_holidays", "params": params, "reply": "", "suggested_followups": []}

    # Mark attendance (supports single/multi/except/bulk/date ranges)
    if any(k in low for k in ("mark ", "pettu", "cheyyi", "chey", "declare")) and any(k in low for k in ("present", "absent", "attendance")):
        def _split_stu_names(seg_text):
            cleaned = re.sub(r"\b(?:today|yesterday|tomorrow|please)\b", " ", str(seg_text or ""), flags=re.IGNORECASE)
            if "(" not in cleaned:
                cleaned = re.sub(r"\bin\s+(?:class|grade|std)\.?\s*(?:10|[1-9]|lkg|ukg)(?:\s*[- ]*\s*[a-d])?\b", " ", cleaned, flags=re.IGNORECASE)
                cleaned = re.sub(r"\b(?:class|grade|std)\.?\s*(?:10|[1-9]|lkg|ukg)(?:\s*[- ]*\s*[a-d])?\b", " ", cleaned, flags=re.IGNORECASE)
                cleaned = re.sub(r"\b(?:section|sec)\.?\s*[a-d]\b", " ", cleaned, flags=re.IGNORECASE)
            cleaned = re.sub(r"\s+", " ", cleaned).strip(" ,.-")
            if not cleaned:
                return []
            return [x.strip(" ,.-") for x in re.split(r",\s*|\s+and\s+", cleaned) if x.strip(" ,.-")]

        if any(k in low for k in ("except", "other than", "leaving", "apart from")):
            exc_m = re.search(r"\b(?:except|other than|leaving|apart from)\s+(.+)$", raw, re.IGNORECASE)
            names = _split_stu_names(exc_m.group(1) if exc_m else "")
            if "absent" in low and "present" not in low:
                params["mark_all_status"] = "Absent"
                params["present_students"] = names
            else:
                params["mark_all_status"] = "Present"
                params["absent_students"] = names
        elif "absent" in low and not any(k in low for k in ("all absent", "section absent", "everyone absent", "whole class absent")):
            m_abs = re.search(r"\b(?:mark|set)\s+(.+?)\s+absent\b", raw, re.IGNORECASE)
            if not m_abs:
                m_abs = re.search(r"^(.+?)\s+absent\s+(?:pettu|cheyyi|chey|cheyandi|mark)\b", raw, re.IGNORECASE)
            if m_abs:
                cand_raw = m_abs.group(1).strip()
                if re.fullmatch(r"(?:all\s+of\s+them|them\s+all)", cand_raw, re.IGNORECASE):
                    params["absent_students"] = ["__ALL_FROM_HISTORY__"]
                else:
                    params["absent_students"] = _split_stu_names(cand_raw)
        elif "present" in low and not any(k in low for k in ("everyone", "all present", "whole", "entire", "my section", "my class", "all student", "every student")) and not (
            re.search(r"\b(?:mark|set)\s+(?:class|grade|std|lkg|ukg|10|[1-9]|sec|section)\b", low)
        ):
            m_pres = re.search(r"\b(?:mark|set)\s+(.+?)\s+present\b", raw, re.IGNORECASE)
            if m_pres:
                cand_raw = m_pres.group(1).strip()
                if re.fullmatch(r"(?:all\s+of\s+them|them\s+all)", cand_raw, re.IGNORECASE):
                    params["present_students"] = ["__ALL_FROM_HISTORY__"]
                else:
                    params["present_students"] = _split_stu_names(cand_raw)
        else:
            params["mark_all_status"] = "Absent" if "absent" in low else "Present"
        return {"intent": "write", "query_type": "", "action_type": "mark_attendance", "params": params, "reply": "", "suggested_followups": []}

    # Add Student(s)
    if re.search(r"\b(?:add|create|new|enroll)\s+(?:a\s+)?students?\b", low):
        if ";" in raw or "\n" in raw:
            seg_body = re.sub(r"^.*?\b(?:add|create|enroll)\s+students?\s*[:\-]?\s*", "", raw, flags=re.IGNORECASE).strip()
            chunks = [c.strip() for c in re.split(r"\s*;\s*|\n+", seg_body) if c.strip()]
            parsed_adds = []
            for ch in chunks:
                cg, cs = _ai_extract_grade_section_from_text(ch)
                cph_m = re.search(r"\b(\+?91[\s-]?)?([6-9]\d{9})\b", ch)
                cgen = "Female" if ("female" in ch.lower() or "girl" in ch.lower()) else "Male"
                c_name = re.sub(r"\b(?:class|grade|std)\.?\s*(?:10|[1-9]|lkg|ukg)(?:\s*[- ]*\s*[a-d])?\b|\b(?:male|female|boy|girl|phone)\b|\b(?:\+?91[\s-]?)?[6-9]\d{9}\b", " ", ch, flags=re.IGNORECASE)
                c_name = re.sub(r"\s+", " ", c_name).strip(" ,.-")
                if c_name:
                    parsed_adds.append({"studentName": c_name, "grade": cg or grade, "section": cs or section or "A", "gender": cgen, "phone": cph_m.group(2) if cph_m else ""})
            if len(parsed_adds) > 1:
                params["students_to_add"] = parsed_adds
                return {"intent": "write", "query_type": "", "action_type": "add_students", "params": params, "reply": "", "suggested_followups": []}

        phone_m = re.search(r"\b(\+?91[\s-]?)?([6-9]\d{9})\b", raw)
        if phone_m:
            params["phone"] = phone_m.group(2)
        if "female" in low or "girl" in low:
            params["gender"] = "Female"
        elif "male" in low or "boy" in low:
            params["gender"] = "Male"
        if params["roll_no"]:
            pass
        dob_m = re.search(r"\b(?:dob|birth\s*date)\s*[:=]?\s*(\d{4}-\d{2}-\d{2})\b", raw, re.IGNORECASE)
        if dob_m:
            params["birth_date"] = dob_m.group(1)
        name_m = re.search(
            r"\b(?:add|create|new|enroll)\s+(?:a\s+)?student\s+(?:named?\s+)?([A-Za-z][A-Za-z\s.]{1,40}?)(?=\s+(?:to|in|class|grade|std|section|sec|phone|mobile|roll|dob|male|female|boy|girl|guardian|parent|,)|$)",
            raw,
            re.IGNORECASE,
        )
        if name_m:
            params["student_name"] = name_m.group(1).strip(" ,.-")
        return {"intent": "write", "query_type": "", "action_type": "add_students", "params": params, "reply": "", "suggested_followups": []}

    # Promote / Transfer students (single or bulk)
    if any(k in low for k in ("promote", "transfer", "move")) and any(k in low for k in ("student", "students", "class", "grade", "section", "roll")):
        # E.g. "Promote all 9th A students to 10th A" or "Transfer Roll 5 from 9th A to 9th B"
        m_dest = re.search(r"\bto\s+([A-Za-z0-9\s-]{2,25})$", raw, re.IGNORECASE)
        src_part = raw[:m_dest.start()] if m_dest else raw
        sg, ss = _ai_extract_grade_section_from_text(src_part)
        params["grade"] = sg
        params["section"] = ss
        params["section_pairs"] = [list(p) for p in _ai_extract_section_pairs(src_part)]
        if m_dest:
            dg, ds = _ai_extract_grade_section_from_text(m_dest.group(1))
            params["promote_grade"] = dg
            params["promote_section"] = ds
        return {"intent": "write", "query_type": "", "action_type": "update_students", "params": params, "reply": "", "suggested_followups": []}

    # Delete Student(s) (single OR bulk section/class — never when clearing a field)
    if re.search(r"\b(?:delete|remove)\s+(?:all\s+|the\s+)?students?\b", low) and not is_clear_req and not _ai_extract_student_fields_from_text(raw):
        if not adm_no and not any(k in low for k in ("all ", "every ", "whole ", "entire ")) and not section_pairs and not grade:
            q_m = re.sub(r"^.*?\b(?:delete|remove)\s+(?:the\s+)?students?\b[:\-\s]*", "", raw, flags=re.IGNORECASE).strip()
            q_m = re.sub(r"\s+", " ", q_m).strip(" ,.-")
            if q_m and ("," in q_m or " and " in q_m.lower()):
                params["target_students"] = [x.strip() for x in re.split(r",\s*|\s+and\s+", q_m, flags=re.IGNORECASE) if x.strip()]
            elif q_m:
                params["student_query"] = q_m
        return {"intent": "write", "query_type": "", "action_type": "delete_students", "params": params, "reply": "", "suggested_followups": []}

    # Enable/Disable IIT track on student(s)
    if "iit" in low and any(k in low for k in ("enable", "add", "move", "put", "assign", "set", "disable", "remove")):
        params["student_updates"] = {"stream": "" if any(k in low for k in ("disable", "remove")) else "IIT"}
        return {"intent": "write", "query_type": "", "action_type": "update_students", "params": params, "reply": "", "suggested_followups": []}

    # Update Student(s) (single OR bulk updates & clear optional fields)
    explicit_student_fields = _ai_extract_student_fields_from_text(raw)
    update_verbs = ("update", "change", "edit", "modify", "set", "clear", "remove", "erase", "unset", "keep", "leave", "make", "teesey", "teesesey", "teeyandi", "unchu", "pettu")
    if (
        (any(k in low for k in update_verbs) and (bool(explicit_student_fields) or "student" in low))
        or (is_clear_req and (hist_ctx.get("domain") == "student" or bool(hist_ctx.get("admission_no")) or bool(hist_ctx.get("field"))))
    ):
        updates = {}
        if is_clear_req:
            cf = list(explicit_student_fields)
            if not cf and hist_ctx.get("field"):
                cf = [hist_ctx["field"]]
            params["clear_fields"] = cf
        else:
            phone_m = re.search(r"\b(\+?91[\s-]?)?([6-9]\d{9})\b", raw)
            if phone_m:
                updates["phone"] = phone_m.group(2)
            email_m = re.search(r"\b([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})\b", raw)
            if email_m:
                updates["email"] = email_m.group(1)
            if "female" in low:
                updates["gender"] = "Female"
            elif "male" in low:
                updates["gender"] = "Male"
            if params["roll_no"] and ("to" in low or "=" in low):
                updates["rollNo"] = params["roll_no"]
            to_val_m = re.search(r"\b(?:to|as)\s+([A-Za-z0-9@._+\-\s,/]{1,80}?)(?=\s+(?:for|in|of)\s+(?:all|class|grade|10|[1-9])|$)", raw, re.IGNORECASE)
            if "guardian" in low or "parent" in low or "father" in low or "mother" in low:
                if to_val_m:
                    updates["guardianName"] = to_val_m.group(1).strip()
            elif "address" in low:
                if to_val_m:
                    updates["address"] = to_val_m.group(1).strip()
            elif "blood" in low and to_val_m:
                updates["bloodGroup"] = to_val_m.group(1).strip()
            elif "note" in low and to_val_m:
                updates["notes"] = to_val_m.group(1).strip()
            elif "remark" in low and to_val_m:
                updates["remarks"] = to_val_m.group(1).strip()
            elif "name" in low and ("student" in low or not any(k in low for k in ("guardian", "parent", "father", "mother"))):
                if to_val_m:
                    updates["studentName"] = to_val_m.group(1).strip()
            elif "dob" in low or "birth" in low:
                dob_m = re.search(r"\b(\d{4}-\d{2}-\d{2})\b", raw)
                if dob_m:
                    updates["birthDate"] = dob_m.group(1)
            elif "inactive" in low:
                updates["status"] = "Inactive"
            elif "active" in low and "status" in low:
                updates["status"] = "Active"

        is_bulk_target = bool(section_pairs and (len(section_pairs) > 1 or any(not p[1] for p in section_pairs))) or any(
            k in low for k in ("all student", "every student", "each student", "andariki", "motham", "all girls", "all boys", "whole class", "entire class", "whole section")
        ) or bool(roll_range)

        if not is_bulk_target and not adm_no and not params["roll_no"]:
            poss_m = re.search(r"\b(?:for|of)\s+([A-Za-z][A-Za-z\s.]{1,35}?)(?:\s+(?:phone|mobile|contact|number|guardian|parent|father|mother|email|address|name|class|grade|section|gender|dob|birth|roll|blood|notes?|remarks?|to|and|keep|leave|empty|blank)\b|$)", raw, re.IGNORECASE)
            if not poss_m:
                poss_m = re.search(r"\b([A-Za-z][A-Za-z\s.]{1,35}?)'s\b", raw, re.IGNORECASE)
            if not poss_m:
                poss_m = re.search(r"\bstudent\s+([A-Za-z][A-Za-z\s.]{1,35}?)(?:\s+(?:phone|mobile|contact|number|guardian|parent|father|mother|email|address|name|class|grade|section|gender|dob|birth|roll|blood|notes?|remarks?|to|and|keep|leave|empty|blank)\b|$)", raw, re.IGNORECASE)
            if poss_m:
                cand_name = poss_m.group(1).strip(" ,.-")
                if cand_name.lower() not in ("the", "a", "an", "student", "students", "that", "this", "it", "all"):
                    params["student_query"] = cand_name

        if not is_bulk_target and not params.get("admission_no") and not params.get("student_query") and not params.get("roll_no"):
            if hist_ctx.get("admission_no"):
                params["admission_no"] = hist_ctx["admission_no"]
            elif hist_ctx.get("student_query"):
                params["student_query"] = hist_ctx["student_query"]

        params["student_updates"] = updates
        return {"intent": "write", "query_type": "", "action_type": "update_students", "params": params, "reply": "", "suggested_followups": []}

    # Read queries
    if any(k in low for k in ("below", "less than", "shortage", "defaulter")) and any(k in low for k in ("75", "60", "attendance", "%")):
        th_m = re.search(r"(\d+)\s*%", low)
        if th_m:
            params["threshold"] = int(th_m.group(1))
        return {"intent": "read", "query_type": "attendance_below_threshold", "action_type": "", "params": params, "reply": "", "suggested_followups": []}

    if any(k in low for k in ("attendance", "haajaru", "present", "absent")):
        if not adm_no:
            stu_q_m = re.search(r"\battendance\s+(?:of|for)\s+(?!today|yesterday|this\s+month|class|grade)([A-Za-z0-9.\s()-]{2,45})$", raw, re.IGNORECASE)
            if stu_q_m and not grade:
                params["student_query"] = stu_q_m.group(1).strip(" ?.")
        if adm_no or params["student_query"]:
            return {"intent": "read", "query_type": "attendance_student", "action_type": "", "params": params, "reply": "", "suggested_followups": []}
        if any(k in low for k in ("monthly", "summary", "report", "percentage", "%")):
            return {"intent": "read", "query_type": "attendance_summary", "action_type": "", "params": params, "reply": "", "suggested_followups": []}
        return {"intent": "read", "query_type": "attendance_today", "action_type": "", "params": params, "reply": "", "suggested_followups": []}

    if any(k in low for k in ("fee", "fees", "pending", "balance", "due", "collection", "receipt")):
        if not adm_no:
            stu_q_m = re.search(r"\b(?:fees?|balance|dues?)\s+(?:of|for)\s+(?!class|grade|all)([A-Za-z0-9.\s()-]{2,45})$", raw, re.IGNORECASE)
            if stu_q_m and not grade:
                params["student_query"] = stu_q_m.group(1).strip(" ?.")
        if adm_no or params["student_query"]:
            return {"intent": "read", "query_type": "fees_student", "action_type": "", "params": params, "reply": "", "suggested_followups": []}
        if "pending" in low or "due" in low or "balance" in low:
            return {"intent": "read", "query_type": "fees_pending" if "student" in low or grade else "fees_summary", "action_type": "", "params": params, "reply": "", "suggested_followups": []}
        return {"intent": "read", "query_type": "fees_summary", "action_type": "", "params": params, "reply": "", "suggested_followups": []}

    if any(k in low for k in ("mark", "marks", "progress", "topper", "result", "exam", "fa-", "sa-", "fa1", "sa1")):
        if not adm_no:
            stu_q_m = re.search(r"\b(?:marks?|progress|result)\s+(?:of|for)\s+(?!class|grade|fa|sa)([A-Za-z0-9.\s()-]{2,45})$", raw, re.IGNORECASE)
            if stu_q_m and not grade:
                params["student_query"] = stu_q_m.group(1).strip(" ?.")
        if adm_no or params["student_query"]:
            return {"intent": "read", "query_type": "marks_student", "action_type": "", "params": params, "reply": "", "suggested_followups": []}
        return {"intent": "read", "query_type": "marks_summary", "action_type": "", "params": params, "reply": "", "suggested_followups": []}

    if any(k in low for k in ("notice", "notices", "circular", "circulars", "announcement")):
        return {"intent": "read", "query_type": "list_notices", "action_type": "", "params": params, "reply": "", "suggested_followups": []}

    if any(k in low for k in ("seat", "seats", "vacancy", "vacancies", "open seats", "house full")):
        return {"intent": "read", "query_type": "seat_availability", "action_type": "", "params": params, "reply": "", "suggested_followups": []}

    if "admission" in low:
        return {"intent": "read", "query_type": "seat_availability", "action_type": "", "params": params, "reply": "", "suggested_followups": []}

    # Class & section-wise student strength breakdown
    if (
        any(k in low for k in (
            "per class", "per section", "each class", "each section",
            "by class", "by section", "class-wise", "classwise", "class wise",
            "section-wise", "sectionwise", "section wise",
            "class strength", "section strength", "class count", "section count",
            "student count", "students count", "strength per", "strength by",
        ))
        and not any(k in low for k in ("fee", "fees", "pending", "due", "attendance", "mark", "marks", "seat", "seats", "vacancy", "vacancies", "admission", "admissions", "notice"))
    ):
        return {"intent": "read", "query_type": "class_strength", "action_type": "", "params": params, "reply": "", "suggested_followups": []}

    # Student filtering (missing phone, gender, IIT, class/section count)
    if (
        any(k in low for k in ("without phone", "missing phone", "no phone", "phone missing", "blank phone"))
        or (any(k in low for k in ("girl", "girls", "female", "boy", "boys", "male")) and any(k in low for k in ("student", "students", "class", "section", "how many", "list", "show", "in ")))
        or (any(k in low for k in ("how many", "count")) and any(k in low for k in ("student", "students", "iit", "girl", "boy")))
    ):
        if any(k in low for k in ("without phone", "missing phone", "no phone", "phone missing", "blank phone")):
            params["missing_phone"] = True
        if any(k in low for k in ("girl", "girls", "female")):
            params["gender"] = "Female"
        elif any(k in low for k in ("boy", "boys", "male")):
            params["gender"] = "Male"
        if any(k in low for k in ("how many", "count")):
            params["count_only"] = True
        return {"intent": "read", "query_type": "student_filter", "action_type": "", "params": params, "reply": "", "suggested_followups": []}

    # Student lookup (name, roll, admission no, or phone)
    phone_q = re.search(r"\b([6-9]\d{9})\b", raw)
    if phone_q and not any(k in low for k in ("update", "edit", "change", "add")):
        params["student_query"] = phone_q.group(1)
        return {"intent": "read", "query_type": "student_lookup", "action_type": "", "params": params, "reply": "", "suggested_followups": []}

    lookup_m = re.search(
        r"\b(?:find|lookup|search|who\s+is|details?\s+(?:of|for)|info\s+(?:of|for)|profile\s+(?:of|for)|phone\s+(?:number\s+)?(?:of|for))\s+(?:student\s+)?(.+)$",
        raw,
        re.IGNORECASE,
    )
    if lookup_m:
        q_val = lookup_m.group(1).strip(" ?.")
        if not adm_no and q_val:
            params["student_query"] = q_val
        return {"intent": "read", "query_type": "student_lookup", "action_type": "", "params": params, "reply": "", "suggested_followups": []}

    if adm_no or any(k in low for k in ("student", "students", "roster", "iit")):
        return {"intent": "read", "query_type": "student_lookup", "action_type": "", "params": params, "reply": "", "suggested_followups": []}

    # Only return school_overview when explicitly requested
    if any(k in low for k in ("overview", "summary", "dashboard", "school stats", "total strength", "school strength")):
        return {"intent": "read", "query_type": "school_overview", "action_type": "", "params": params, "reply": "", "suggested_followups": []}

    return {"intent": "unknown", "query_type": "", "action_type": "", "params": params, "reply": "", "suggested_followups": []}


def _stu_name(s):
    return str(s.get("studentName") or s.get("name") or s.get("student_name") or s.get("full_name") or "").strip()


def _stu_roll(s):
    return str(s.get("rollNo") or s.get("roll_no") or s.get("rollNumber") or "").strip()


def _stu_adm(s):
    return str(s.get("admissionNo") or s.get("admission_no") or "").strip().upper()


def _stu_grade(s):
    raw_g = str(s.get("grade") or s.get("class") or s.get("class_name") or "").strip()
    return _normalize_erp_grade(raw_g) or raw_g


def _stu_section(s):
    return _normalize_erp_section(s.get("section") or "A")


def _stu_phone(s):
    return str(s.get("phone") or s.get("mobile") or s.get("contact") or "").strip()


def _stu_guardian(s):
    return str(s.get("guardianName") or s.get("guardian_name") or s.get("parentName") or "").strip()


def _ai_normalize_student_dict(s):
    if not isinstance(s, dict):
        return s
    out = dict(s)
    out["studentName"] = _stu_name(s)
    out["rollNo"] = _stu_roll(s)
    out["admissionNo"] = _stu_adm(s)
    out["grade"] = _stu_grade(s)
    out["section"] = _stu_section(s)
    out["phone"] = _stu_phone(s)
    out["guardianName"] = _stu_guardian(s)
    return out


def _ai_phonetic_fold(text):
    s = str(text or "").lower().strip()
    if not s:
        return ""
    for src, dst in (
        ("dh", "d"),
        ("th", "t"),
        ("bh", "b"),
        ("kh", "k"),
        ("gh", "g"),
        ("ph", "f"),
        ("sh", "s"),
        ("ch", "c"),
        ("ee", "i"),
        ("oo", "u"),
        ("aa", "a"),
    ):
        s = s.replace(src, dst)
    s = s.replace("y", "i").replace("w", "v")
    s = re.sub(r"([a-z0-9])\1+", r"\1", s)
    return s


def _ai_name_forms(raw_name):
    clean = re.sub(r"[^a-z0-9\s]", " ", str(raw_name or "").lower())
    clean = re.sub(r"\s+", " ", clean).strip()
    tokens = [t for t in clean.split(" ") if t]
    compact = "".join(tokens)

    no_init_tokens = [t for t in tokens if not (len(t) == 1 and t.isalpha())]
    if not no_init_tokens:
        no_init_tokens = list(tokens)
    no_init = " ".join(no_init_tokens)
    no_init_compact = "".join(no_init_tokens)

    phon_tokens = [_ai_phonetic_fold(t) for t in tokens if _ai_phonetic_fold(t)]
    phon_clean = " ".join(phon_tokens)
    phon_compact = "".join(phon_tokens)

    phon_noinit_tokens = [_ai_phonetic_fold(t) for t in no_init_tokens if _ai_phonetic_fold(t)]
    phon_noinit = " ".join(phon_noinit_tokens)
    phon_noinit_compact = "".join(phon_noinit_tokens)

    return {
        "clean": clean,
        "tokens": tokens,
        "compact": compact,
        "no_init": no_init,
        "no_init_tokens": no_init_tokens,
        "no_init_compact": no_init_compact,
        "phon_clean": phon_clean,
        "phon_tokens": phon_tokens,
        "phon_compact": phon_compact,
        "phon_noinit": phon_noinit,
        "phon_noinit_tokens": phon_noinit_tokens,
        "phon_noinit_compact": phon_noinit_compact,
    }


def _ai_describe_search_scope(scoped_students, grade="", section=""):
    by_grade = {}
    for s in scoped_students:
        g = _stu_grade(s)
        sec = _stu_section(s)
        if g:
            by_grade.setdefault(g, set()).add(sec)

    if not by_grade:
        if grade and section:
            return f"{grade} (Section {section}) — 0 students"
        if grade:
            return f"{grade} — 0 students"
        return "0 students"

    ordered_grades = sorted(by_grade.keys(), key=lambda g: ERP_GRADE_ORDER.get(g, 999))
    if grade and len(ordered_grades) == 1:
        secs = ", ".join(sorted(by_grade[ordered_grades[0]]))
        return f"{ordered_grades[0]} (Sections {secs}) — {len(scoped_students)} students"

    parts = [f"{g} ({', '.join(sorted(by_grade[g]))})" for g in ordered_grades[:6]]
    if len(ordered_grades) > 6:
        parts.append(f"+{len(ordered_grades) - 6} more classes")
    return f"{'; '.join(parts)} — {len(scoped_students)} students"


def find_matching_students(students, query="", admission_no="", roll_no="", grade="", section="", min_score=0.72):
    """
    Search permitted students across all matching classes/sections with defensive schema reading,
    initial/spacing normalization, phonetic folding, and SequenceMatcher typo tolerance.
    Returns dict: {"matches": [...], "suggestions": [...], "scope_label": "...", "searched_count": N, "top_score": float}
    """
    raw_q = str(query or "").strip()
    inline_adm = str(admission_no or "").strip().upper()
    inline_roll = str(roll_no or "").strip()
    inline_grade = _normalize_erp_grade(grade) if grade else ""
    inline_sec = _normalize_erp_section(section) if section else ""

    # Parse inline disambiguation chips like "G. Rakshitha (Roll 14, Class 10 C)" or "VBHS-2601"
    if raw_q:
        adm_in_q = re.search(r"\b(VBHS[-_][A-Za-z0-9-]+|VBHS\d+[A-Za-z0-9-]*)\b", raw_q, re.IGNORECASE)
        if adm_in_q and not inline_adm:
            inline_adm = adm_in_q.group(1).upper()

        paren_m = re.search(r"\(([^)]+)\)", raw_q)
        if paren_m:
            paren_txt = paren_m.group(1)
            r_in_p = re.search(r"\broll\s*(?:no\.?)?\s*[:#]?\s*(\d{1,3})\b", paren_txt, re.IGNORECASE)
            if r_in_p and not inline_roll:
                inline_roll = r_in_p.group(1)
            g_p, s_p = _ai_extract_grade_section_from_text(paren_txt)
            if g_p and not inline_grade:
                inline_grade = g_p
            if s_p and not inline_sec:
                inline_sec = s_p
            raw_q = re.sub(r"\([^)]*\)", "", raw_q).strip(" ,.-")

    norm_students = [_ai_normalize_student_dict(s) for s in students if isinstance(s, dict)]
    scoped = list(norm_students)
    if inline_grade:
        scoped = [s for s in scoped if s.get("grade") == inline_grade]
    if inline_sec:
        scoped = [s for s in scoped if str(s.get("section") or "A").upper() == inline_sec.upper()]

    scope_label = _ai_describe_search_scope(scoped, inline_grade, inline_sec)

    # 1. Exact Admission No match
    if inline_adm:
        exact = _find_student_by_admission_no(scoped, inline_adm)
        if exact:
            return {"matches": [exact], "suggestions": [], "scope_label": scope_label, "searched_count": len(scoped), "top_score": 1.0}
        exact_any = _find_student_by_admission_no(norm_students, inline_adm)
        if exact_any and not inline_grade and not inline_sec:
            return {"matches": [exact_any], "suggestions": [], "scope_label": scope_label, "searched_count": len(scoped), "top_score": 1.0}

    # 2. Roll No match (handles explicit roll_no OR "Roll 14" / "#14" / "14")
    eff_roll = inline_roll
    if not eff_roll and raw_q:
        rm = re.match(r"^(?:roll\s*(?:no\.?|number)?\s*)?#?(\d{1,3})$", raw_q, re.IGNORECASE)
        if rm:
            eff_roll = rm.group(1)

    if eff_roll and not raw_q or (eff_roll and re.match(r"^(?:roll\s*(?:no\.?|number)?\s*)?#?\d{1,3}$", raw_q, re.IGNORECASE)):
        clean_roll = str(eff_roll).strip().lstrip("0") or "0"
        roll_matches = [
            s for s in scoped
            if str(s.get("rollNo") or "").strip() != ""
            and (str(s.get("rollNo") or "").strip().lstrip("0") or "0") == clean_roll
        ]
        return {
            "matches": roll_matches,
            "suggestions": [],
            "scope_label": scope_label,
            "searched_count": len(scoped),
            "top_score": 1.0 if roll_matches else 0.0,
        }

    # If both a name AND roll_no came from a chip like "G. Rakshitha (Roll 14, Class 10 C)", narrow by roll if present
    if eff_roll:
        clean_roll = str(eff_roll).strip().lstrip("0") or "0"
        roll_narrowed = [
            s for s in scoped
            if str(s.get("rollNo") or "").strip() != ""
            and (str(s.get("rollNo") or "").strip().lstrip("0") or "0") == clean_roll
        ]
        if roll_narrowed:
            scoped = roll_narrowed

    if not raw_q:
        return {"matches": [], "suggestions": [], "scope_label": scope_label, "searched_count": len(scoped), "top_score": 0.0}

    # Check if raw_q is an admission number
    adm_direct = _find_student_by_admission_no(scoped, raw_q)
    if adm_direct:
        return {"matches": [adm_direct], "suggestions": [], "scope_label": scope_label, "searched_count": len(scoped), "top_score": 1.0}

    q_digits = re.sub(r"\D", "", raw_q)
    qf = _ai_name_forms(raw_q)
    scored = []

    for stu in scoped:
        best = 0.0
        if len(q_digits) >= 5:
            p_digits = re.sub(r"\D", "", str(stu.get("phone") or ""))
            if p_digits and q_digits in p_digits:
                best = 1.0

        sf = _ai_name_forms(stu.get("studentName") or "")
        if sf["clean"] and qf["clean"]:
            # Exact forms (1.0)
            if (
                qf["clean"] == sf["clean"]
                or (qf["compact"] and qf["compact"] == sf["compact"])
                or (len(qf["no_init"]) >= 3 and qf["no_init"] == sf["no_init"])
            ):
                best = max(best, 1.0)

            # Phonetic exact match (0.97)
            if (
                (len(qf["phon_compact"]) >= 3 and qf["phon_compact"] == sf["phon_compact"])
                or (len(qf["phon_noinit"]) >= 3 and qf["phon_noinit"] == sf["phon_noinit"])
                or (len(qf["phon_noinit_compact"]) >= 3 and qf["phon_noinit_compact"] == sf["phon_noinit_compact"])
            ):
                best = max(best, 0.97)

            # Exact token match (0.95)
            if (
                (len(qf["no_init"]) >= 3 and qf["no_init"] in sf["tokens"])
                or (len(qf["phon_noinit"]) >= 3 and qf["phon_noinit"] in sf["phon_tokens"])
            ):
                best = max(best, 0.95)

            # Substring match (0.92)
            if (
                (len(qf["no_init"]) >= 4 and (qf["no_init"] in sf["no_init"] or qf["no_init"] in sf["clean"]))
                or (len(qf["compact"]) >= 4 and qf["compact"] in sf["compact"])
                or (len(qf["phon_noinit_compact"]) >= 4 and qf["phon_noinit_compact"] in sf["phon_compact"])
            ):
                best = max(best, 0.92)

            # Fuzzy / transposition SequenceMatcher across normalized forms
            pairs = [
                (qf["clean"], sf["clean"]),
                (qf["compact"], sf["compact"]),
                (qf["no_init"], sf["no_init"]),
                (qf["no_init_compact"], sf["no_init_compact"]),
                (qf["phon_clean"], sf["phon_clean"]),
                (qf["phon_compact"], sf["phon_compact"]),
                (qf["phon_noinit"], sf["phon_noinit"]),
                (qf["phon_noinit_compact"], sf["phon_noinit_compact"]),
            ]
            for a, b in pairs:
                if a and b:
                    ratio = difflib.SequenceMatcher(None, a, b).ratio()
                    if ratio > best:
                        best = ratio

            # Token-by-token best match (handles initials omitted, reordered/misspelled parts)
            q_tok_list = qf["no_init_tokens"] if len(qf["no_init_tokens"]) >= 2 else (qf["tokens"] if len(qf["tokens"]) >= 2 else [])
            if q_tok_list and sf["tokens"]:
                tok_scores = []
                for qt in q_tok_list:
                    qp = _ai_phonetic_fold(qt)
                    t_best = 0.0
                    for st, sp in zip(sf["tokens"], sf["phon_tokens"]):
                        r1 = difflib.SequenceMatcher(None, qt, st).ratio()
                        r2 = difflib.SequenceMatcher(None, qp, sp).ratio() if (qp and sp) else 0.0
                        t_best = max(t_best, r1, r2)
                    tok_scores.append(t_best)
                avg_tok = sum(tok_scores) / len(tok_scores)
                # Slightly temper pure token average when single short token wouldn't reach here
                if avg_tok > best:
                    best = avg_tok

        if best > 0:
            scored.append({"student": stu, "score": round(best, 4)})

    scored.sort(
        key=lambda item: (
            -item["score"],
            ERP_GRADE_ORDER.get(item["student"].get("grade"), 999),
            str(item["student"].get("section") or "A"),
            str(item["student"].get("rollNo") or ""),
            str(item["student"].get("studentName") or ""),
        )
    )

    if not scored:
        return {"matches": [], "suggestions": [], "scope_label": scope_label, "searched_count": len(scoped), "top_score": 0.0}

    top_score = scored[0]["score"]
    exact_hits = [r for r in scored if r["score"] >= 0.99]
    if exact_hits:
        return {
            "matches": [r["student"] for r in exact_hits],
            "suggestions": [],
            "scope_label": scope_label,
            "searched_count": len(scoped),
            "top_score": top_score,
        }

    strong_hits = [r for r in scored if r["score"] >= 0.90]
    if strong_hits:
        return {
            "matches": [r["student"] for r in strong_hits],
            "suggestions": [],
            "scope_label": scope_label,
            "searched_count": len(scoped),
            "top_score": top_score,
        }

    fuzzy_hits = [r for r in scored if r["score"] >= min_score]
    if fuzzy_hits:
        # If one fuzzy candidate is clearly stronger than #2, select it directly
        if len(fuzzy_hits) >= 2 and fuzzy_hits[0]["score"] >= 0.85 and (fuzzy_hits[0]["score"] - fuzzy_hits[1]["score"]) >= 0.10:
            return {
                "matches": [fuzzy_hits[0]["student"]],
                "suggestions": [],
                "scope_label": scope_label,
                "searched_count": len(scoped),
                "top_score": top_score,
            }
        return {
            "matches": [r["student"] for r in fuzzy_hits],
            "suggestions": [],
            "scope_label": scope_label,
            "searched_count": len(scoped),
            "top_score": top_score,
        }

    suggestions = [r["student"] for r in scored if r["score"] >= 0.55][:3]
    return {
        "matches": [],
        "suggestions": suggestions,
        "scope_label": scope_label,
        "searched_count": len(scoped),
        "top_score": top_score,
    }


def _ai_resolve_student(students, query="", admission_no="", roll_no="", grade="", section=""):
    res = find_matching_students(
        students,
        query=query,
        admission_no=admission_no,
        roll_no=roll_no,
        grade=grade,
        section=section,
    )
    matches = res["matches"]
    if len(matches) == 1:
        return matches[0], []
    if len(matches) > 1:
        return None, matches
    return None, []


def _ai_format_student_label(stu):
    name = _stu_name(stu)
    roll = _stu_roll(stu) or "—"
    grade = _stu_grade(stu)
    sec = _stu_section(stu)
    return f"{name} (Roll {roll}, {grade} {sec})"


def _ai_format_student_disambiguation(matches, query_label, action_hint="", attendance_status="", date_str=""):
    rows = [
        [
            str(idx),
            _stu_name(s),
            _stu_roll(s) or "—",
            f"{_stu_grade(s)} - Sec {_stu_section(s)}",
            _stu_adm(s),
            _stu_phone(s) or "—",
        ]
        for idx, s in enumerate(matches[:15], start=1)
    ]

    att_word = attendance_status.lower() if attendance_status in ("Present", "Absent") else ""
    when_suffix = f" on {date_str}" if (date_str and date_str != _ist_today_str()) else " today"

    if att_word:
        followups = [
            f"Mark {_ai_format_student_label(s)} {att_word}{when_suffix}"
            for s in matches[:6]
        ]
        if len(matches) >= 2:
            followups.append(f"Mark ALL of them {att_word}{when_suffix}")
        question = f"Whom should I mark {att_word}?"
    else:
        followups = [
            f"{action_hint} {_ai_format_student_label(s)}".strip()
            if action_hint
            else f"Find student {_ai_format_student_label(s)}"
            for s in matches[:6]
        ]
        question = "Which student did you mean?"

    lines = [
        f"{idx}. {_stu_name(s)} — Roll {_stu_roll(s) or '—'} ({_stu_grade(s)} - Sec {_stu_section(s)})"
        for idx, s in enumerate(matches[:8], start=1)
    ]
    reply_text = f"Found {len(matches)} student(s) matching '{query_label}'. {question}\n" + "\n".join(lines)

    return {
        "type": "clarify",
        "reply": reply_text,
        "options": followups,
        "highlights": [{"label": "Matches Found", "value": str(len(matches))}],
        "columns": ["#", "Full Name", "Roll No.", "Class - Section", "Admission No", "Phone"],
        "rows": rows,
        "suggested_followups": followups,
    }


def _ai_format_no_student_match(query_label, search_res, action_hint="", attendance_status="", date_str=""):
    scope_label = search_res.get("scope_label") or "accessible students"
    suggestions = search_res.get("suggestions") or []
    att_word = attendance_status.lower() if attendance_status in ("Present", "Absent") else ""
    when_suffix = f" on {date_str}" if (date_str and date_str != _ist_today_str()) else " today"

    if suggestions:
        sugg_lines = [
            f"{idx}. {_stu_name(s)} — Roll {_stu_roll(s) or '—'} ({_stu_grade(s)} - Sec {_stu_section(s)})"
            for idx, s in enumerate(suggestions, start=1)
        ]
        if att_word:
            followups = [
                f"Mark {_ai_format_student_label(s)} {att_word}{when_suffix}"
                for s in suggestions
            ]
        else:
            followups = [
                f"{action_hint} {_ai_format_student_label(s)}".strip()
                if action_hint
                else f"Find student {_ai_format_student_label(s)}"
                for s in suggestions
            ]
        reply = (
            f"No exact match found for '{query_label}' (Searched {scope_label}). "
            f"Did you mean one of these closest matches?\n" + "\n".join(sugg_lines)
        )
        rows = [
            [str(idx), _stu_name(s), _stu_roll(s) or "—", f"{_stu_grade(s)} - Sec {_stu_section(s)}", _stu_adm(s)]
            for idx, s in enumerate(suggestions, start=1)
        ]
        return {
            "type": "clarify",
            "reply": reply,
            "options": followups,
            "highlights": [{"label": "Search Scope", "value": scope_label}],
            "columns": ["#", "Full Name", "Roll No.", "Class - Section", "Admission No"],
            "rows": rows,
            "suggested_followups": followups,
        }

    return {
        "type": "clarify",
        "reply": f"Could not find any student matching '{query_label}' (Searched {scope_label}). Please check the spelling, Roll No., or Admission No.",
        "options": [],
        "highlights": [{"label": "Search Scope", "value": scope_label}],
        "columns": [],
        "rows": [],
        "suggested_followups": ["List all students"],
    }


def _ai_check_teacher_rbac(user, plan, raw_message):
    """Enforce strict teacher class/section & Principal-only protections. Returns (error_msg, status) or None."""
    if user.get("role") != "teacher":
        return None

    t_grade = str(user.get("assignedGrade") or "").strip()
    t_section = str(user.get("assignedSection") or "").strip().upper()
    if not t_grade or not t_section:
        return ("No class/section scope assigned to your teacher account. Contact Principal.", 403)

    scope_label = _ai_teacher_scope_label(user)
    intent = str(plan.get("intent") or "").strip().lower()
    action_type = str(plan.get("action_type") or "").strip().lower()
    query_type = str(plan.get("query_type") or "").strip().lower()
    params = plan.get("params") if isinstance(plan.get("params"), dict) else {}
    low = str(raw_message or "").lower()

    if intent == "forbidden":
        msg = str(plan.get("reply") or "").strip() or (
            f"Access denied. Your teacher account is strictly scoped to {scope_label}. "
            "Teachers cannot modify fees, teacher accounts, other sections, or school-wide website settings."
        )
        return (msg, 403)

    # Reject teacher attempts to manage teacher accounts or website/admin settings or fees
    if any(k in low for k in ("teacher account", "teacher login", "teacher password", "create teacher", "delete teacher", "reset teacher")):
        return ("Access denied. Teacher accounts and passwords can only be managed by the Principal.", 403)

    if intent == "write" or action_type:
        if action_type in _AI_PRINCIPAL_ONLY_WRITE_ACTIONS or action_type not in _AI_TEACHER_ALLOWED_WRITE_ACTIONS:
            reason_map = {
                "post_notice": "I'm unable to do that because only the Principal can publish notices.",
                "edit_notice": "I'm unable to do that because only the Principal can edit notices.",
                "delete_notice": "I'm unable to do that because only the Principal can delete notices.",
                "delete_all_notices": "I'm unable to do that because only the Principal can delete all notices.",
                "delete_notices": "I'm unable to do that because only the Principal can delete notices.",
                "add_student": "I'm unable to do that because only the Principal can add student records.",
                "add_students": "I'm unable to do that because only the Principal can add student records.",
                "update_student": "I'm unable to do that because only the Principal can edit student profile records.",
                "update_students": "I'm unable to do that because only the Principal can edit student profile records.",
                "update_student_details": "I'm unable to do that because only the Principal can edit student profile records.",
                "delete_student": "I'm unable to do that because only the Principal can delete student records.",
                "delete_students": "I'm unable to do that because only the Principal can delete student records.",
                "update_vacancies": "I'm unable to do that because only the Principal can modify vacancy seat counts.",
                "toggle_admissions": "I'm unable to do that because only the Principal can open or close online admissions.",
                "record_fee_payment": "I'm unable to do that because only the Principal can record or modify fee payments.",
                "update_fee": "I'm unable to do that because only the Principal can edit or delete fee records.",
                "fee_structure": "I'm unable to do that because only the Principal can modify fee structures.",
                "set_fee_structure": "I'm unable to do that because only the Principal can modify fee structures.",
                "edit_fee_receipt": "I'm unable to do that because only the Principal can edit fee receipts.",
                "delete_fee_receipt": "I'm unable to do that because only the Principal can delete fee receipts.",
                "manage_teachers": "I'm unable to do that because only the Principal can manage teacher accounts.",
                "manage_admissions": "I'm unable to do that because only the Principal can manage website admissions.",
                "manage_website_settings": "I'm unable to do that because only the Principal can modify website settings, gallery memories, or inbox messages.",
            }
            return (
                reason_map.get(
                    action_type,
                    f"I'm unable to do that because teachers can only view or update attendance and marks within {scope_label}.",
                ),
                403,
            )

        if bool(params.get("apply_all_classes")) or str(params.get("target_scope") or "").lower() == "school_all":
            return ("I'm unable to do that because school-wide changes across all classes are restricted to the Principal.", 403)

    if query_type in ("teachers_list", "admissions_list", "list_admission_requests", "memories_list", "messages_list"):
        return (f"I'm unable to do that because {query_type.replace('_', ' ')} can only be viewed by the Principal.", 403)

    # Check if teacher asked for "class-wise" or "all classes" across school when restricted
    if (
        (t_grade.upper() != "ALL" or t_section != "ALL")
        and any(k in low for k in ("class-wise", "classwise", "all classes", "whole school", "entire school", "other section", "other class"))
    ):
        return (
            f"Access denied. School-wide or multi-section queries are restricted to the Principal. Your account is scoped to {scope_label}.",
            403,
        )

    # Validate explicit grade/section in both parsed params and raw prompt text
    txt_grade, txt_section = _ai_extract_grade_section_from_text(raw_message)
    req_grade_raw = str(params.get("grade") or txt_grade or "").strip()
    req_sec_raw = str(params.get("section") or txt_section or "").strip().upper()

    norm_grade = ""
    if req_grade_raw and req_grade_raw.upper() != "ALL":
        norm_grade = _normalize_erp_grade(req_grade_raw) or req_grade_raw
    norm_section = ""
    if req_sec_raw and req_sec_raw != "ALL":
        norm_section = _normalize_erp_section(req_sec_raw)

    if norm_grade or norm_section:
        check_grade = norm_grade or ("Class 9" if t_grade.upper() == "ALL" else t_grade)
        check_sec = norm_section or ("A" if t_section == "ALL" else t_section)
        access_err = _check_teacher_class_access(user, check_grade, check_sec)
        if access_err:
            return (access_err[0].get("error") or f"Access denied. Limited to {scope_label}.", 403)

    if query_type in ("seat_availability", "seats_status", "admissions_status") and any(k in low for k in ("applicant", "application", "pending review", "admission request")):
        return ("Access denied. Website admission applications can only be reviewed by the Principal.", 403)

    adm_candidates = []
    if str(params.get("admission_no") or "").strip():
        adm_candidates.append(str(params.get("admission_no") or "").strip())
    for item in (params.get("marks_updates") or []):
        if isinstance(item, dict):
            s_tok = str(item.get("student") or "").strip()
            if re.match(r"^(?:VBHS[-_][A-Za-z0-9-]+|VBHS\d+[A-Za-z0-9-]*)$", s_tok, re.IGNORECASE):
                adm_candidates.append(s_tok)
    for item in list(params.get("absent_students") or []) + list(params.get("present_students") or []):
        s_tok = str(item or "").strip()
        if re.match(r"^(?:VBHS[-_][A-Za-z0-9-]+|VBHS\d+[A-Za-z0-9-]*)$", s_tok, re.IGNORECASE):
            adm_candidates.append(s_tok)

    if adm_candidates:
        all_students = _load_erp_collection("erp_students", ERP_STUDENTS_TMP_FILE)
        for adm_param in adm_candidates:
            target_stu = _find_student_by_admission_no(all_students, adm_param)
            if target_stu:
                stu_err = _check_teacher_class_access(user, target_stu.get("grade"), target_stu.get("section"))
                if stu_err:
                    return (stu_err[0].get("error") or f"Access denied. Limited to {scope_label}.", 403)

    return None


def _ai_resolve_scope_filters(user, params):
    """Resolve effective (grade_filter, section_filter) for read queries."""
    role = user.get("role")
    raw_g = str(params.get("grade") or "").strip()
    raw_s = str(params.get("section") or "").strip().upper()

    grade_filter = ""
    if raw_g and raw_g.upper() != "ALL":
        grade_filter = _normalize_erp_grade(raw_g) or raw_g
    section_filter = ""
    if raw_s and raw_s != "ALL":
        section_filter = _normalize_erp_section(raw_s)

    if role == "teacher":
        t_grade = str(user.get("assignedGrade") or "").strip()
        t_section = str(user.get("assignedSection") or "").strip().upper()
        if t_grade.upper() != "ALL":
            grade_filter = t_grade
        if t_section != "ALL":
            section_filter = t_section

    return grade_filter, section_filter


def _ai_build_whatsapp_alerts(absent_students, grade, section, date_str):
    alerts = []
    try:
        parsed_d = datetime.datetime.strptime(date_str, "%Y-%m-%d")
        formatted_date = parsed_d.strftime("%-d %b %Y")
    except Exception:
        formatted_date = date_str

    for stu in absent_students:
        raw_phone = str(stu.get("phone") or "").strip()
        digits = re.sub(r"\D", "", raw_phone)
        wa_phone = f"91{digits}" if len(digits) == 10 else (digits if len(digits) >= 10 else "")
        gender = str(stu.get("gender") or "").strip().lower()
        relation = "son" if gender == "male" else ("daughter" if gender == "female" else "ward")
        parent_name = str(stu.get("guardianName") or "").strip() or "Parent"
        msg = (
            f"Dear {parent_name},\n\n"
            f"Your {relation} {stu.get('studentName', '')} ({grade}, Section {section}) was marked absent on {formatted_date}.\n\n"
            "If your child is not absent or in case of any query, kindly inform the school management or contact +91 94405 83566.\n\n"
            "- VIJAYA BHARATHI E.M. HIGH SCHOOL"
        )
        alerts.append({
            "admissionNo": str(stu.get("admissionNo") or ""),
            "studentName": str(stu.get("studentName") or ""),
            "guardianName": parent_name,
            "phone": raw_phone,
            "waPhone": wa_phone,
            "hasPhone": bool(wa_phone),
            "message": msg,
            "waUrl": f"https://wa.me/{wa_phone}?text={urllib.parse.quote(msg)}" if wa_phone else "",
        })
    return alerts


def _ai_handle_read_query(user, plan, raw_message):
    query_type = str(plan.get("query_type") or "school_overview").strip().lower()
    params = plan.get("params") if isinstance(plan.get("params"), dict) else {}
    role = user.get("role")
    today_ist = _ist_today_str()
    grade_filter, section_filter = _ai_resolve_scope_filters(user, params)

    all_students = _sort_erp_students([_ai_normalize_student_dict(s) for s in _load_erp_collection("erp_students", ERP_STUDENTS_TMP_FILE)])
    active_students = [
        s for s in all_students
        if s.get("status", "Active") == "Active"
        and (role != "teacher" or not _check_teacher_class_access(user, s.get("grade"), s.get("section")))
    ]
    scoped_students = [
        s for s in active_students
        if (not grade_filter or s.get("grade") == grade_filter)
        and (not section_filter or str(s.get("section") or "A").upper() == section_filter)
    ]

    # 1. Attendance Today / Specific Date
    if query_type == "attendance_today":
        date_str = _normalize_attendance_date(params.get("date")) or today_ist
        all_attendance = _load_erp_collection("erp_attendance", ERP_ATTENDANCE_TMP_FILE)

        # Single class/section view if both grade and section resolved (always true for single-section teacher)
        if grade_filter and section_filter:
            day_info = _resolve_date_day_status(all_attendance, grade_filter, section_filter, date_str)
            if day_info["isHoliday"]:
                return {
                    "type": "answer",
                    "reply": f"{grade_filter} - Section {section_filter} on {date_str} is marked as a Holiday ({day_info['holidayReason']}).",
                    "highlights": [
                        {"label": "Class & Section", "value": f"{grade_filter} - Sec {section_filter}"},
                        {"label": "Date", "value": date_str},
                        {"label": "Day Status", "value": f"Holiday ({day_info['holidayReason']})"},
                        {"label": "Active Students", "value": str(len(scoped_students))},
                    ],
                    "columns": [],
                    "rows": [],
                    "suggested_followups": ["Monthly attendance summary", "Students below 75% attendance"],
                }

            recs = (day_info["doc"] or {}).get("records") or {}
            present_count = 0
            absent_count = 0
            rows = []
            for stu in scoped_students:
                adm = str(stu.get("admissionNo") or "").strip().upper()
                st = _normalize_attendance_status(recs.get(adm)) if day_info["alreadyMarked"] else "Pending"
                if st == "Present":
                    present_count += 1
                elif st == "Absent":
                    absent_count += 1
                rows.append([
                    str(stu.get("rollNo") or "—"),
                    adm,
                    str(stu.get("studentName") or ""),
                    st or "Pending",
                    str(stu.get("phone") or "—") if st == "Absent" else "—",
                ])

            status_label = "Marked" if day_info["alreadyMarked"] else "Not Marked Yet"
            pct = round((present_count / len(scoped_students)) * 100, 1) if (day_info["alreadyMarked"] and scoped_students) else 0
            reply_msg = (
                f"Attendance for {grade_filter} - Section {section_filter} on {date_str} is {status_label}: "
                f"{present_count} Present, {absent_count} Absent out of {len(scoped_students)} active students."
                if day_info["alreadyMarked"]
                else f"Attendance for {grade_filter} - Section {section_filter} on {date_str} has not been submitted yet ({len(scoped_students)} active students)."
            )
            return {
                "type": "answer",
                "reply": reply_msg,
                "highlights": [
                    {"label": "Status", "value": status_label},
                    {"label": "Total", "value": str(len(scoped_students))},
                    {"label": "Present", "value": str(present_count) if day_info["alreadyMarked"] else "—"},
                    {"label": "Absent", "value": str(absent_count) if day_info["alreadyMarked"] else "—"},
                    {"label": "Attendance %", "value": f"{pct}%" if day_info["alreadyMarked"] else "—"},
                ],
                "columns": ["Roll", "Admission No", "Student Name", "Status", "Parent Phone"],
                "rows": rows,
                "suggested_followups": (
                    ["Students below 75% in my class", "Mark my section present today"]
                    if role == "teacher"
                    else ["Students below 75% attendance", f"Mark {grade_filter} {section_filter} present today"]
                ),
            }

        # Multi-class breakdown (Principal or wildcard teacher)
        pairs_map = {}
        for stu in scoped_students:
            g = str(stu.get("grade") or "")
            s = str(stu.get("section") or "A").upper()
            if g:
                pairs_map.setdefault((g, s), []).append(stu)

        sorted_pairs = sorted(pairs_map.keys(), key=lambda p: (ERP_GRADE_ORDER.get(p[0], 999), p[1]))
        total_active = len(scoped_students)
        total_present = 0
        total_absent = 0
        marked_sections = 0
        holiday_sections = 0
        rows = []

        for g, s in sorted_pairs:
            cls_list = pairs_map[(g, s)]
            day_info = _resolve_date_day_status(all_attendance, g, s, date_str)
            if day_info["isHoliday"]:
                holiday_sections += 1
                rows.append([g, f"Sec {s}", f"Holiday ({day_info['holidayReason']})", str(len(cls_list)), "—", "—", "—"])
            elif day_info["alreadyMarked"]:
                marked_sections += 1
                recs = (day_info["doc"] or {}).get("records") or {}
                p_cnt = sum(1 for st in cls_list if _normalize_attendance_status(recs.get(str(st.get("admissionNo") or "").upper())) == "Present")
                a_cnt = sum(1 for st in cls_list if _normalize_attendance_status(recs.get(str(st.get("admissionNo") or "").upper())) == "Absent")
                total_present += p_cnt
                total_absent += a_cnt
                pct = round((p_cnt / len(cls_list)) * 100, 1) if cls_list else 0
                rows.append([g, f"Sec {s}", "Marked", str(len(cls_list)), str(p_cnt), str(a_cnt), f"{pct}%"])
            else:
                rows.append([g, f"Sec {s}", "Pending", str(len(cls_list)), "—", "—", "—"])

        overall_marked_total = total_present + total_absent
        overall_pct = round((total_present / overall_marked_total) * 100, 1) if overall_marked_total else 0
        return {
            "type": "answer",
            "reply": (
                f"Attendance snapshot for {date_str}: {marked_sections}/{len(sorted_pairs)} sections marked "
                f"({total_present} Present, {total_absent} Absent, {holiday_sections} Holiday)."
            ),
            "highlights": [
                {"label": "Date", "value": date_str},
                {"label": "Total Students", "value": str(total_active)},
                {"label": "Marked Sections", "value": f"{marked_sections}/{len(sorted_pairs)}"},
                {"label": "Present / Absent", "value": f"{total_present} / {total_absent}"},
                {"label": "Overall %", "value": f"{overall_pct}%" if overall_marked_total else "—"},
            ],
            "columns": ["Class", "Section", "Status", "Total", "Present", "Absent", "Attendance %"],
            "rows": rows,
            "suggested_followups": ["Students below 75% attendance", "Class-wise pending fees"],
        }

    # 2. Attendance Summary & Below Threshold
    if query_type in ("attendance_below_threshold", "attendance_summary"):
        all_attendance = _load_erp_collection("erp_attendance", ERP_ATTENDANCE_TMP_FILE)
        all_time = bool(params.get("all_time"))
        month_str = "all" if all_time else (_normalize_attendance_month(params.get("month"), today_ist) or today_ist[:7])
        try:
            threshold = float(params.get("threshold") or 75)
        except (TypeError, ValueError):
            threshold = 75.0

        # Index attendance docs by (grade, section)
        docs_by_pair = {}
        for d in all_attendance:
            if month_str != "all" and not str(d.get("date") or "").startswith(month_str):
                continue
            key = (str(d.get("grade") or ""), str(d.get("section") or "A").upper())
            docs_by_pair.setdefault(key, []).append(d)

        summary_rows = []
        pct_sum = 0.0
        pct_count = 0
        for stu in scoped_students:
            adm = str(stu.get("admissionNo") or "").strip().upper()
            g = str(stu.get("grade") or "")
            s = str(stu.get("section") or "A").upper()
            pair_docs = docs_by_pair.get((g, s), [])
            working_docs = [doc for doc in pair_docs if not _is_holiday_doc(doc)]
            holiday_docs = [doc for doc in pair_docs if _is_holiday_doc(doc)]
            statuses = []
            for doc in working_docs:
                st = _normalize_attendance_status((doc.get("records") or {}).get(adm))
                if st:
                    statuses.append(st)
            stats = _compute_attendance_counts(statuses, holidays_count=len(holiday_docs))
            if stats["workingDays"] > 0:
                pct_sum += stats["percentage"]
                pct_count += 1
            summary_rows.append({
                "admissionNo": adm,
                "rollNo": str(stu.get("rollNo") or "—"),
                "studentName": str(stu.get("studentName") or ""),
                "grade": g,
                "section": s,
                **stats,
            })

        avg_pct = round(pct_sum / pct_count, 1) if pct_count else 0.0
        period_label = "All Time" if month_str == "all" else month_str

        if query_type == "attendance_below_threshold":
            below = [r for r in summary_rows if r["workingDays"] > 0 and r["percentage"] < threshold]
            below.sort(key=lambda r: (r["percentage"], r["studentName"]))
            rows = [
                [r["admissionNo"], r["rollNo"], r["studentName"], r["grade"], f"Sec {r['section']}", str(r["workingDays"]), str(r["present"]), str(r["absent"]), f"{r['percentage']}%"]
                for r in below[:60]
            ]
            reply_msg = (
                f"Found {len(below)} student(s) below {int(threshold) if threshold.is_integer() else threshold}% attendance ({period_label})."
                if below
                else (
                    f"No students are below {int(threshold) if threshold.is_integer() else threshold}% attendance for {period_label}."
                    if pct_count > 0
                    else f"No working-day attendance has been recorded yet for {period_label}."
                )
            )
            return {
                "type": "answer",
                "reply": reply_msg,
                "highlights": [
                    {"label": "Period", "value": period_label},
                    {"label": "Students Checked", "value": str(len(summary_rows))},
                    {"label": f"Below {int(threshold)}%", "value": str(len(below))},
                    {"label": "Avg Attendance", "value": f"{avg_pct}%" if pct_count else "—"},
                ],
                "columns": ["Admission No", "Roll", "Student Name", "Class", "Section", "Working Days", "Present", "Absent", "%"],
                "rows": rows,
                "suggested_followups": ["Today's attendance", "All-time attendance summary"],
            }

        summary_rows.sort(key=lambda r: (r["percentage"], ERP_GRADE_ORDER.get(r["grade"], 999), r["section"], r["rollNo"]))
        rows = [
            [r["admissionNo"], r["rollNo"], r["studentName"], r["grade"], f"Sec {r['section']}", str(r["workingDays"]), str(r["present"]), str(r["absent"]), f"{r['percentage']}%"]
            for r in summary_rows[:60]
        ]
        return {
            "type": "answer",
            "reply": f"Attendance summary for {period_label}: {len(summary_rows)} student(s), average attendance {avg_pct}%.",
            "highlights": [
                {"label": "Period", "value": period_label},
                {"label": "Students", "value": str(len(summary_rows))},
                {"label": "With Records", "value": str(pct_count)},
                {"label": "Average %", "value": f"{avg_pct}%" if pct_count else "—"},
            ],
            "columns": ["Admission No", "Roll", "Student Name", "Class", "Section", "Working Days", "Present", "Absent", "%"],
            "rows": rows,
            "suggested_followups": ["Students below 75% attendance", "Today's attendance"],
        }

    # 3. Single Student Attendance
    if query_type == "attendance_student":
        search_res = find_matching_students(
            active_students,
            query=params.get("student_query"),
            admission_no=params.get("admission_no"),
            roll_no=params.get("roll_no"),
            grade=grade_filter,
            section=section_filter,
        )
        matches = search_res["matches"]
        if len(matches) > 1:
            return _ai_format_student_disambiguation(matches, params.get("student_query") or params.get("roll_no"), action_hint="Attendance of")
        if not matches:
            return _ai_format_no_student_match(params.get("student_query") or params.get("admission_no") or params.get("roll_no"), search_res, action_hint="Attendance of")
        stu = matches[0]

        adm = str(stu.get("admissionNo") or "").strip().upper()
        stu_g = str(stu.get("grade") or "")
        stu_s = str(stu.get("section") or "A").upper()
        all_attendance = _load_erp_collection("erp_attendance", ERP_ATTENDANCE_TMP_FILE)
        docs_by_date = {}
        for doc in all_attendance:
            dv = str(doc.get("date") or "").strip()
            if not dv:
                continue
            recs = doc.get("records") or {}
            if (doc.get("grade") == stu_g and str(doc.get("section") or "A").upper() == stu_s) or adm in recs:
                docs_by_date[dv] = doc

        logs = []
        working_statuses = []
        holidays_cnt = 0
        for dv in sorted(docs_by_date.keys(), reverse=True):
            doc = docs_by_date[dv]
            if _is_holiday_doc(doc):
                holidays_cnt += 1
                logs.append([dv, "Holiday", str(doc.get("holidayReason") or "Holiday")])
            else:
                st = _normalize_attendance_status((doc.get("records") or {}).get(adm))
                if st:
                    working_statuses.append(st)
                    logs.append([dv, st, "—"])

        stats = _compute_attendance_counts(working_statuses, holidays_cnt)
        return {
            "type": "answer",
            "reply": (
                f"{stu.get('studentName')} ({adm}, {stu_g} - Sec {stu_s}) has {stats['percentage']}% attendance "
                f"({stats['present']} Present / {stats['workingDays']} Working Days)."
            ),
            "highlights": [
                {"label": "Student", "value": f"{stu.get('studentName')} ({adm})"},
                {"label": "Working Days", "value": str(stats["workingDays"])},
                {"label": "Present / Absent", "value": f"{stats['present']} / {stats['absent']}"},
                {"label": "Attendance %", "value": f"{stats['percentage']}%"},
            ],
            "columns": ["Date", "Status", "Remarks"],
            "rows": logs[:20],
            "suggested_followups": [f"Marks for {adm}", f"Fees for {adm}" if role == "principal" else "Today's attendance"],
        }

    # 4. Marks Lookup / Summary
    if query_type in ("marks_student", "marks_summary"):
        all_exams = _load_erp_collection("erp_exams", ERP_EXAMS_TMP_FILE)
        req_exam = _canonical_exam_name(params.get("exam_name"))
        req_subject = _canonical_subject_name(params.get("subject")) if params.get("subject") else ""

        if query_type == "marks_student" or params.get("admission_no") or params.get("student_query"):
            search_res = find_matching_students(
                active_students,
                query=params.get("student_query"),
                admission_no=params.get("admission_no"),
                roll_no=params.get("roll_no"),
                grade=grade_filter,
                section=section_filter,
            )
            matches = search_res["matches"]
            if len(matches) > 1:
                return _ai_format_student_disambiguation(matches, params.get("student_query") or params.get("roll_no"), action_hint="Marks of")
            if not matches and query_type == "marks_student":
                return _ai_format_no_student_match(params.get("student_query") or params.get("admission_no") or params.get("roll_no"), search_res, action_hint="Marks of")
            stu = matches[0] if matches else None
            if stu:
                adm = str(stu.get("admissionNo") or "").strip().upper()
                adm_tok = _normalize_admission_no_token(adm)
                stu_g = str(stu.get("grade") or "")
                stu_s = str(stu.get("section") or "A").upper()
                rows = []
                total_obt = 0.0
                total_max = 0.0
                for doc in all_exams:
                    if doc.get("grade") != stu_g or str(doc.get("section") or "A").upper() != stu_s:
                        continue
                    ex_name = str(doc.get("examName") or "")
                    if req_exam and ex_name.lower() != req_exam.lower():
                        continue
                    subj = str(doc.get("subject") or "")
                    if req_subject and subj.lower() != req_subject.lower():
                        continue
                    scheme = _get_subject_scheme(ex_name, stu_g, stu_s, subj)
                    if not scheme["eligible"]:
                        continue
                    marks_map = doc.get("marks") or {}
                    entry = marks_map.get(adm) or next((v for k, v in marks_map.items() if _normalize_admission_no_token(k) == adm_tok), None)
                    if not isinstance(entry, dict):
                        continue
                    ex_s, int_s, tot_s, ab = _extract_subject_scores(entry, scheme)
                    if not ab and tot_s is None:
                        continue
                    t_max = scheme["totalMax"]
                    pct = round((tot_s / t_max) * 100, 1) if (tot_s is not None and t_max > 0) else 0.0
                    grade_l = "AB" if ab else _calculate_grade(pct)
                    total_max += t_max
                    if tot_s is not None:
                        total_obt += tot_s
                    rows.append([
                        ex_name,
                        scheme["subject"],
                        "AB" if ab else (str(ex_s) if scheme["hasInternals"] else str(tot_s)),
                        "—" if not scheme["hasInternals"] else ("AB" if ab else str(int_s)),
                        "AB" if ab else f"{tot_s}/{t_max}",
                        f"{pct}%" if not ab else "—",
                        grade_l,
                    ])

                overall_pct = round((total_obt / total_max) * 100, 1) if total_max > 0 else 0.0
                return {
                    "type": "answer",
                    "reply": (
                        f"Marks report for {stu.get('studentName')} ({adm}, {stu_g} - Sec {stu_s}): "
                        f"{round(total_obt, 1)}/{round(total_max, 1)} ({overall_pct}%)."
                        if rows
                        else f"No saved exam marks found for {stu.get('studentName')} ({adm}){f' in {req_exam}' if req_exam else ''}."
                    ),
                    "highlights": [
                        {"label": "Student", "value": f"{stu.get('studentName')} ({adm})"},
                        {"label": "Subjects Recorded", "value": str(len(rows))},
                        {"label": "Total", "value": f"{round(total_obt, 1)}/{round(total_max, 1)}" if total_max else "—"},
                        {"label": "Overall %", "value": f"{overall_pct}%" if total_max else "—"},
                    ],
                    "columns": ["Exam", "Subject", "Exam Score", "Internal", "Total", "%", "Grade"],
                    "rows": rows,
                    "suggested_followups": ["Attendance of this student", "Class marks summary"],
                }

        # Class/Exam/Subject Summary
        target_exam = req_exam or "FA-1"
        matching_docs = [
            d for d in all_exams
            if str(d.get("examName") or "").strip().lower() == target_exam.lower()
            and (not grade_filter or d.get("grade") == grade_filter)
            and (not section_filter or str(d.get("section") or "A").upper() == section_filter)
            and (not req_subject or str(d.get("subject") or "").strip().lower() == req_subject.lower())
            and (role != "teacher" or not _check_teacher_class_access(user, d.get("grade"), d.get("section")))
        ]
        rows = []
        all_pcts = []
        for doc in matching_docs:
            g = str(doc.get("grade") or "")
            s = str(doc.get("section") or "A").upper()
            subj = str(doc.get("subject") or "")
            scheme = _get_subject_scheme(target_exam, g, s, subj)
            if not scheme["eligible"]:
                continue
            marks_map = doc.get("marks") or {}
            scores = []
            ab_cnt = 0
            pass_cnt = 0
            for entry in marks_map.values():
                _, _, tot_s, ab = _extract_subject_scores(entry, scheme)
                if ab:
                    ab_cnt += 1
                elif tot_s is not None:
                    scores.append(tot_s)
                    pct = (tot_s / scheme["totalMax"]) * 100 if scheme["totalMax"] > 0 else 0
                    all_pcts.append(pct)
                    if pct >= 35.0:
                        pass_cnt += 1
            avg_score = round(sum(scores) / len(scores), 1) if scores else 0
            rows.append([
                g,
                f"Sec {s}",
                scheme["subject"],
                str(len(scores)),
                str(ab_cnt),
                f"{avg_score}/{scheme['totalMax']}" if scores else "—",
                f"{pass_cnt}/{len(scores)}" if scores else "—",
            ])

        overall_avg = round(sum(all_pcts) / len(all_pcts), 1) if all_pcts else 0.0
        return {
            "type": "answer",
            "reply": (
                f"{target_exam} marks summary across {len(rows)} subject record(s) (average {overall_avg}%)."
                if rows
                else f"No saved marks found for {target_exam}{' in ' + grade_filter if grade_filter else ''} yet."
            ),
            "highlights": [
                {"label": "Exam", "value": target_exam},
                {"label": "Subject Sheets", "value": str(len(rows))},
                {"label": "Entries Graded", "value": str(len(all_pcts))},
                {"label": "Average %", "value": f"{overall_avg}%" if all_pcts else "—"},
            ],
            "columns": ["Class", "Section", "Subject", "Appeared", "Absent", "Avg Score", "Passed"],
            "rows": rows[:60],
            "suggested_followups": [f"SA-1 marks summary", "Students below 75% attendance"],
        }

    # 5. Fees Summary / Pending / Student Ledger
    if query_type in ("fees_summary", "fees_pending", "fees_student"):
        fee_docs = _load_erp_collection("erp_fees", ERP_FEES_TMP_FILE)
        fee_by_adm = {_normalize_admission_no_token(d.get("admissionNo") or d.get("id")): d for d in fee_docs}

        if query_type == "fees_student" or params.get("admission_no") or params.get("student_query"):
            search_res = find_matching_students(
                active_students,
                query=params.get("student_query"),
                admission_no=params.get("admission_no"),
                roll_no=params.get("roll_no"),
                grade=grade_filter,
                section=section_filter,
            )
            matches = search_res["matches"]
            if len(matches) > 1:
                return _ai_format_student_disambiguation(matches, params.get("student_query") or params.get("roll_no"), action_hint="Fees of")
            if not matches and query_type == "fees_student":
                return _ai_format_no_student_match(params.get("student_query") or params.get("admission_no") or params.get("roll_no"), search_res, action_hint="Fees of")
            stu = matches[0] if matches else None
            if stu:
                adm_tok = _normalize_admission_no_token(stu.get("admissionNo"))
                view = _build_student_fee_view(stu, fee_by_adm.get(adm_tok))
                rows = [
                    [p.get("receiptNo", "—"), p.get("date", "—"), p.get("feeHead", "Tuition Fee"), p.get("paymentMode", "Cash"), _ai_format_inr(p.get("amount", 0)), p.get("remarks", "—") or "—"]
                    for p in view["payments"]
                ]
                return {
                    "type": "answer",
                    "reply": (
                        f"Fee ledger for {view['studentName']} ({view['admissionNo']}, {view['grade']} - Sec {view['section']}): "
                        f"Net Fee {_ai_format_inr(view['netFee'])}, Paid {_ai_format_inr(view['paidAmount'])}, Balance Due {_ai_format_inr(view['balanceDue'])}."
                    ),
                    "highlights": [
                        {"label": "Net Fee", "value": _ai_format_inr(view["netFee"])},
                        {"label": "Paid", "value": _ai_format_inr(view["paidAmount"])},
                        {"label": "Balance Due", "value": _ai_format_inr(view["balanceDue"])},
                        {"label": "Receipts", "value": str(len(view["payments"]))},
                    ],
                    "columns": ["Receipt No", "Date", "Fee Head", "Mode", "Amount", "Remarks"],
                    "rows": rows,
                    "suggested_followups": (
                        [f"Record fee payment for {view['admissionNo']}", "Class-wise pending fees"]
                        if role == "principal"
                        else ["Today's attendance in my class"]
                    ),
                }

        ledgers = [
            _build_student_fee_view(stu, fee_by_adm.get(_normalize_admission_no_token(stu.get("admissionNo"))))
            for stu in scoped_students
        ]
        total_exp = sum(v["netFee"] for v in ledgers)
        total_col = sum(v["paidAmount"] for v in ledgers)
        total_pen = sum(v["balanceDue"] for v in ledgers)
        pending_count = sum(1 for v in ledgers if v["balanceDue"] > 0)

        # Class-wise summary when Principal queries across classes without filtering a single class
        if role == "principal" and not grade_filter and query_type == "fees_summary":
            by_class = {}
            for v in ledgers:
                g = v["grade"] or "Other"
                b = by_class.setdefault(g, {"count": 0, "expected": 0.0, "collected": 0.0, "pending": 0.0, "pendingStudents": 0})
                b["count"] += 1
                b["expected"] += v["netFee"]
                b["collected"] += v["paidAmount"]
                b["pending"] += v["balanceDue"]
                if v["balanceDue"] > 0:
                    b["pendingStudents"] += 1

            rows = []
            for cls_name in sorted(by_class.keys(), key=lambda c: ERP_GRADE_ORDER.get(c, 999)):
                b = by_class[cls_name]
                rows.append([
                    cls_name,
                    str(b["count"]),
                    _ai_format_inr(b["expected"]),
                    _ai_format_inr(b["collected"]),
                    _ai_format_inr(b["pending"]),
                    str(b["pendingStudents"]),
                ])

            return {
                "type": "answer",
                "reply": (
                    f"Class-wise fee summary across {len(ledgers)} active students: "
                    f"{_ai_format_inr(total_col)} collected, {_ai_format_inr(total_pen)} pending ({pending_count} students with dues)."
                ),
                "highlights": [
                    {"label": "Total Expected", "value": _ai_format_inr(total_exp)},
                    {"label": "Collected", "value": _ai_format_inr(total_col)},
                    {"label": "Pending Due", "value": _ai_format_inr(total_pen)},
                    {"label": "Students w/ Dues", "value": str(pending_count)},
                ],
                "columns": ["Class", "Students", "Expected", "Collected", "Pending Due", "Due Students"],
                "rows": rows,
                "suggested_followups": ["Students with pending fees", "Today's attendance"],
            }

        # Student-level pending list
        sorted_ledgers = sorted(
            [v for v in ledgers if (query_type != "fees_pending" or v["balanceDue"] > 0)],
            key=lambda v: (-v["balanceDue"], ERP_GRADE_ORDER.get(v["grade"], 999), v["section"], v["studentName"]),
        )
        rows = [
            [v["admissionNo"], v["studentName"], v["grade"], f"Sec {v['section']}", _ai_format_inr(v["netFee"]), _ai_format_inr(v["paidAmount"]), _ai_format_inr(v["balanceDue"])]
            for v in sorted_ledgers[:60]
        ]
        return {
            "type": "answer",
            "reply": (
                f"Fee ledger for {len(ledgers)} student(s): {_ai_format_inr(total_col)} collected, "
                f"{_ai_format_inr(total_pen)} pending across {pending_count} student(s)."
            ),
            "highlights": [
                {"label": "Expected", "value": _ai_format_inr(total_exp)},
                {"label": "Collected", "value": _ai_format_inr(total_col)},
                {"label": "Pending Due", "value": _ai_format_inr(total_pen)},
                {"label": "Due Students", "value": str(pending_count)},
            ],
            "columns": ["Admission No", "Student Name", "Class", "Section", "Net Fee", "Paid", "Balance Due"],
            "rows": rows,
            "suggested_followups": ["Today's attendance", "Students below 75% attendance"],
        }

    # 6. Student Filter (class, section, gender, missing phone, IIT, count)
    if query_type == "student_filter":
        gender_filter = str(params.get("gender") or "").strip().lower()
        missing_phone = bool(params.get("missing_phone"))
        is_iit_filter = bool(params.get("is_iit"))
        count_only = bool(params.get("count_only"))

        filtered = list(scoped_students)
        filter_labels = []
        if grade_filter:
            filter_labels.append(grade_filter)
        if section_filter:
            filter_labels.append(f"Sec {section_filter}")
        if gender_filter in ("male", "female"):
            filtered = [s for s in filtered if str(s.get("gender") or "").strip().lower() == gender_filter]
            filter_labels.append("Female" if gender_filter == "female" else "Male")
        if missing_phone:
            filtered = [
                s for s in filtered
                if len(re.sub(r"\D", "", str(s.get("phone") or ""))) < 10
            ]
            filter_labels.append("Missing Phone")
        if is_iit_filter:
            filtered = [s for s in filtered if is_iit_eligible(s.get("grade"), s.get("section"))]
            filter_labels.append("IIT Track")

        filter_desc = ", ".join(filter_labels) if filter_labels else "All Active Students"
        rows = [
            [
                str(s.get("admissionNo") or ""),
                str(s.get("rollNo") or "—"),
                str(s.get("studentName") or ""),
                str(s.get("grade") or ""),
                f"Sec {s.get('section') or 'A'}",
                str(s.get("gender") or "—"),
                str(s.get("phone") or "Missing"),
                str(s.get("guardianName") or "—"),
            ]
            for s in filtered[:60]
        ]
        return {
            "type": "answer",
            "reply": (
                f"Count for {filter_desc}: {len(filtered)} active student(s)."
                if count_only
                else f"Found {len(filtered)} active student(s) matching [{filter_desc}]."
            ),
            "highlights": [
                {"label": "Matched Students", "value": str(len(filtered))},
                {"label": "Filter", "value": filter_desc},
            ],
            "columns": [] if count_only and not filtered else ["Admission No", "Roll", "Student Name", "Class", "Section", "Gender", "Phone", "Guardian"],
            "rows": [] if count_only and len(filtered) == 0 else rows,
            "suggested_followups": ["Students without phone numbers", "Today's attendance"],
        }

    # 7. Students Lookup (exact single-student profile with attendance, marks, fee status OR multi-match list)
    if query_type in ("students_lookup", "student_lookup"):
        q_str = str(params.get("student_query") or params.get("admission_no") or params.get("roll_no") or "").strip()
        if q_str or params.get("roll_no") or params.get("admission_no"):
            search_res = find_matching_students(
                active_students,
                query=q_str,
                admission_no=params.get("admission_no"),
                roll_no=params.get("roll_no"),
                grade=grade_filter,
                section=section_filter,
            )
            multi_matches = search_res["matches"]
            if len(multi_matches) > 1:
                return _ai_format_student_disambiguation(multi_matches, q_str or params.get("roll_no"))
            stu = multi_matches[0] if len(multi_matches) == 1 else None
            if stu:
                adm = str(stu.get("admissionNo") or "").strip().upper()
                stu_g = str(stu.get("grade") or "")
                stu_s = str(stu.get("section") or "A").upper()

                # Attendance stats
                all_att = _load_erp_collection("erp_attendance", ERP_ATTENDANCE_TMP_FILE)
                working_statuses = []
                holidays_cnt = 0
                for doc in all_att:
                    recs = doc.get("records") or {}
                    if (doc.get("grade") == stu_g and str(doc.get("section") or "A").upper() == stu_s) or adm in recs:
                        if _is_holiday_doc(doc):
                            holidays_cnt += 1
                        else:
                            st = _normalize_attendance_status(recs.get(adm))
                            if st:
                                working_statuses.append(st)
                att_stats = _compute_attendance_counts(working_statuses, holidays_cnt)
                att_txt = (
                    f"{att_stats['percentage']}% ({att_stats['present']}/{att_stats['workingDays']})"
                    if att_stats["workingDays"] > 0
                    else "No records"
                )

                # Marks summary
                all_exams = _load_erp_collection("erp_exams", ERP_EXAMS_TMP_FILE)
                adm_tok = _normalize_admission_no_token(adm)
                marks_obt = 0.0
                marks_max = 0.0
                subj_cnt = 0
                for edoc in all_exams:
                    if edoc.get("grade") != stu_g or str(edoc.get("section") or "A").upper() != stu_s:
                        continue
                    scheme = _get_subject_scheme(str(edoc.get("examName") or ""), stu_g, stu_s, str(edoc.get("subject") or ""))
                    if not scheme["eligible"]:
                        continue
                    mmap = edoc.get("marks") or {}
                    entry = mmap.get(adm) or next((v for k, v in mmap.items() if _normalize_admission_no_token(k) == adm_tok), None)
                    if not isinstance(entry, dict):
                        continue
                    _, _, tot_s, ab = _extract_subject_scores(entry, scheme)
                    if not ab and tot_s is not None:
                        marks_obt += tot_s
                        marks_max += scheme["totalMax"]
                        subj_cnt += 1
                marks_txt = (
                    f"{round((marks_obt / marks_max) * 100, 1)}% ({round(marks_obt, 1)}/{round(marks_max, 1)}, {subj_cnt} entries)"
                    if marks_max > 0
                    else "No marks entered"
                )

                # Fee ledger
                fee_docs = _load_erp_collection("erp_fees", ERP_FEES_TMP_FILE)
                fee_doc = next((d for d in fee_docs if _normalize_admission_no_token(d.get("admissionNo") or d.get("id")) == adm_tok), None)
                fee_view = _build_student_fee_view(stu, fee_doc)
                fee_txt = f"Paid {_ai_format_inr(fee_view['paidAmount'])} / {_ai_format_inr(fee_view['netFee'])} (Due {_ai_format_inr(fee_view['balanceDue'])})"

                return {
                    "type": "answer",
                    "reply": (
                        f"{stu.get('studentName')} ({adm}) is in {stu_g} - Section {stu_s} "
                        f"(Roll {stu.get('rollNo') or '—'}, Phone: {stu.get('phone') or '—'}). "
                        f"Attendance: {att_txt}. Marks: {marks_txt}. Fees: {fee_txt}."
                    ),
                    "highlights": [
                        {"label": "Class & Section", "value": f"{stu_g} - Sec {stu_s} (Roll {stu.get('rollNo') or '—'})"},
                        {"label": "Phone", "value": str(stu.get("phone") or "—")},
                        {"label": "Attendance", "value": att_txt},
                        {"label": "Fee Balance", "value": _ai_format_inr(fee_view["balanceDue"])},
                    ],
                    "columns": ["Field", "Details"],
                    "rows": [
                        ["Admission No", adm],
                        ["Student Name", str(stu.get("studentName") or "")],
                        ["Class & Section", f"{stu_g} - Section {stu_s}"],
                        ["Roll No / Gender", f"{stu.get('rollNo') or '—'} / {stu.get('gender') or '—'}"],
                        ["Guardian", str(stu.get("guardianName") or "—")],
                        ["Phone", str(stu.get("phone") or "—")],
                        ["Attendance", att_txt],
                        ["Marks Summary", marks_txt],
                        ["Fee Status", fee_txt],
                    ],
                    "suggested_followups": (
                        [f"Marks for {adm}", f"Fees for {adm}", f"Update phone for {adm} to 9876543210"]
                        if role == "principal"
                        else [f"Marks for {adm}", f"Attendance for {adm}"]
                    ),
                }

            return _ai_format_no_student_match(q_str or params.get("admission_no") or params.get("roll_no"), search_res)

        iit_cnt = sum(1 for s in scoped_students if is_iit_eligible(s.get("grade"), s.get("section")))
        rows = [
            [
                str(s.get("admissionNo") or ""),
                str(s.get("rollNo") or "—"),
                str(s.get("studentName") or ""),
                str(s.get("grade") or ""),
                f"Sec {s.get('section') or 'A'}",
                str(s.get("gender") or "—"),
                str(s.get("phone") or "—"),
            ]
            for s in scoped_students[:60]
        ]
        return {
            "type": "answer",
            "reply": f"Found {len(scoped_students)} active student(s).",
            "highlights": [
                {"label": "Students Shown", "value": str(len(scoped_students))},
                {"label": "IIT Track", "value": str(iit_cnt)},
            ],
            "columns": ["Admission No", "Roll", "Student Name", "Class", "Section", "Gender", "Phone"],
            "rows": rows,
            "suggested_followups": ["Students without phone numbers", "Today's attendance"],
        }

    # 7b. Class & Section-wise Student Strength
    if query_type == "class_strength":
        by_pair = {}
        for stu in scoped_students:
            g = str(stu.get("grade") or "").strip() or "Unassigned"
            s = str(stu.get("section") or "A").strip().upper()
            bucket = by_pair.setdefault((g, s), {"total": 0, "boys": 0, "girls": 0, "iit": 0})
            bucket["total"] += 1
            gen = str(stu.get("gender") or "").strip().lower()
            if gen == "male":
                bucket["boys"] += 1
            elif gen == "female":
                bucket["girls"] += 1
            if is_iit_eligible(g, s) or str(stu.get("stream") or "").strip().upper() == "IIT":
                bucket["iit"] += 1

        sorted_pairs = sorted(
            by_pair.keys(),
            key=lambda p: (ERP_GRADE_ORDER.get(p[0], 999), p[1]),
        )
        rows = []
        for g, s in sorted_pairs:
            b = by_pair[(g, s)]
            rows.append([
                g,
                f"Sec {s}",
                str(b["total"]),
                str(b["boys"]),
                str(b["girls"]),
                str(b["iit"]),
            ])

        total_students = len(scoped_students)
        classes_covered = len({g for g, _ in sorted_pairs if g != "Unassigned"})
        sections_count = len(sorted_pairs)
        total_boys = sum(b["boys"] for b in by_pair.values())
        total_girls = sum(b["girls"] for b in by_pair.values())
        total_iit = sum(b["iit"] for b in by_pair.values())

        scope_title = (
            "school-wide"
            if (role == "principal" and not grade_filter and not section_filter)
            else f"{grade_filter or 'all permitted classes'}{f' - Sec {section_filter}' if section_filter else ''}"
        )
        return {
            "type": "answer",
            "reply": (
                f"Class & section-wise student strength ({scope_title}): "
                f"{total_students} active student(s) across {classes_covered} class(es) and {sections_count} section(s)."
                if rows
                else f"No active students found for {scope_title}."
            ),
            "highlights": [
                {"label": "TOTAL STUDENTS", "value": str(total_students)},
                {"label": "CLASSES COVERED", "value": str(classes_covered)},
                {"label": "SECTIONS", "value": str(sections_count)},
                {"label": "BOYS / GIRLS", "value": f"{total_boys} / {total_girls}"},
                {"label": "IIT TRACK", "value": str(total_iit)},
            ],
            "columns": ["CLASS", "SECTION", "STUDENTS", "BOYS", "GIRLS", "IIT TRACK"],
            "rows": rows,
            "suggested_followups": (
                ["Today's attendance", "Class-wise pending fees", "Seat availability"]
                if role == "principal"
                else ["Today's attendance", "Students below 75% in my class"]
            ),
        }

    # 8. Notices List
    if query_type in ("notices_list", "list_notices"):
        notices = load_notices()
        rows = [
            [str(idx), str(n.get("date") or ""), str(n.get("category") or "CIRCULAR"), str(n.get("title") or ""), str(n.get("content") or n.get("description") or "")]
            for idx, n in enumerate(notices, start=1)
        ]
        return {
            "type": "answer",
            "reply": (
                f"There are currently {len(notices)} live notice(s) on the School Notice Board."
                if notices
                else "There are currently 0 active notices on the School Notice Board."
            ),
            "highlights": [{"label": "Active Circulars", "value": str(len(notices))}],
            "columns": ["#", "Date", "Category", "Title", "Message"],
            "rows": rows,
            "suggested_followups": (
                ["Post a holiday notice", "Delete all notices"] if notices and role == "principal"
                else (["Post a holiday notice", "Seat availability"] if role == "principal" else ["Today's attendance"])
            ),
        }

    # 8. Seats & Admissions Status
    if query_type in ("seat_availability", "seats_status", "admissions_status"):
        seats = load_seats()
        settings = load_settings()
        adm_open = bool(settings.get("admissions_open", True))
        total_seats = sum(int((seats.get(cls) or {}).get("availableSeats") or 0) for cls in VALID_CLASSES)
        rows = []
        for cls in VALID_CLASSES:
            info = seats.get(cls, {"availableSeats": 0, "status": "House Full"})
            iit_txt = "—"
            if cls in ("Class 6", "Class 7", "Class 8", "Class 9"):
                iit_cfg = (settings.get("iit_seats") or {}).get(cls, {"total": 10, "allocated": 0})
                rem = max(0, int(iit_cfg.get("total", 10)) - int(iit_cfg.get("allocated", 0)))
                iit_txt = f"{rem}/{iit_cfg.get('total', 10)}"
            rows.append([cls, str(info.get("availableSeats", 0)), str(info.get("status", "House Full")), iit_txt])

        highlights = [
            {"label": "Admissions", "value": "OPEN" if adm_open else "CLOSED"},
            {"label": "Total Open Seats", "value": str(total_seats)},
        ]
        if role == "principal":
            applications = load_admissions()
            pending_apps = sum(1 for a in applications if a.get("status") == "Pending Review")
            approved_apps = sum(1 for a in applications if a.get("status") == "Approved")
            highlights.extend([
                {"label": "Applications", "value": str(len(applications))},
                {"label": "Pending Review", "value": str(pending_apps)},
                {"label": "Approved", "value": str(approved_apps)},
            ])

        return {
            "type": "answer",
            "reply": (
                f"Online Admissions are currently {'OPEN' if adm_open else 'CLOSED'}. "
                f"Total available seats across classes: {total_seats}."
            ),
            "highlights": highlights,
            "columns": ["Class", "Open Seats", "Status", "IIT Remaining"],
            "rows": rows,
            "suggested_followups": (
                ["Close admissions" if adm_open else "Open admissions", "Class-wise pending fees"]
                if role == "principal"
                else ["Today's attendance"]
            ),
        }

    # 8b. Teachers / Staff List (Principal Only)
    if query_type == "teachers_list":
        teachers = [_format_teacher_record(t) for t in _get_all_teachers()]
        rows = [
            [
                t["username"],
                t["name"],
                t["title"],
                "All Classes" if t["assignedGrade"].upper() == "ALL" else t["assignedGrade"],
                "All Sections" if t["assignedSection"].upper() == "ALL" else f"Sec {t['assignedSection']}",
                t["status"],
            ]
            for t in teachers
        ]
        active_cnt = sum(1 for t in teachers if t["status"] == "Active")
        return {
            "type": "answer",
            "reply": f"Found {len(teachers)} teacher account(s) ({active_cnt} Active).",
            "highlights": [
                {"label": "Total Staff", "value": str(len(teachers))},
                {"label": "Active", "value": str(active_cnt)},
            ],
            "columns": ["Login ID", "Name", "Title", "Class", "Section", "Status"],
            "rows": rows,
            "suggested_followups": ["List all notices", "Today's attendance"],
        }

    # 8c. Admissions Applications List (Principal Only)
    if query_type in ("list_admission_requests", "admissions_list"):
        apps = load_admissions()
        settings = load_settings()
        adm_open = bool(settings.get("admissions_open", True))
        if grade_filter:
            apps = [a for a in apps if _normalize_erp_grade(a.get("grade")) == grade_filter]
        apps.sort(
            key=lambda a: str(a.get("submissionDate") or a.get("createdAt") or ""),
            reverse=True,
        )
        pending_cnt = sum(
            1 for a in apps if str(a.get("status") or "").strip().lower() in ("pending review", "pending")
        )
        approved_cnt = sum(
            1 for a in apps if str(a.get("status") or "").strip().lower() == "approved"
        )
        rejected_cnt = sum(
            1
            for a in apps
            if str(a.get("status") or "").strip().lower()
            in ("rejected", "re-upload requested", "declined")
        )
        rows = [
            [
                str(a.get("referenceCode") or a.get("id") or "—"),
                str(a.get("studentName") or "—"),
                str(a.get("grade") or "—"),
                str(a.get("phone") or "—"),
                str(a.get("status") or "Pending Review"),
                str(a.get("submissionDate") or a.get("createdAt") or "")[:10] or "—",
            ]
            for a in apps[:60]
        ]
        followups = []
        if pending_cnt > 0:
            followups.append("Approve all pending admission requests")
        if approved_cnt > 0:
            followups.append("Enroll approved admissions")
        followups.append("Seat availability")
        return {
            "type": "answer",
            "reply": (
                f"Found {len(apps)} admission request(s): {pending_cnt} Pending Review, "
                f"{approved_cnt} Approved, {rejected_cnt} Rejected."
                if apps
                else "No admission applications have been submitted yet."
            ),
            "highlights": [
                {"label": "TOTAL APPLICATIONS", "value": str(len(apps))},
                {"label": "PENDING REVIEW", "value": str(pending_cnt)},
                {"label": "APPROVED", "value": str(approved_cnt)},
                {"label": "REJECTED", "value": str(rejected_cnt)},
                {"label": "ADMISSIONS STATUS", "value": "OPEN" if adm_open else "CLOSED"},
            ],
            "columns": ["REF ID", "APPLICANT NAME", "CLASS", "PARENT PHONE", "STATUS", "DATE"],
            "rows": rows,
            "suggested_followups": followups,
        }

    # 8d. Gallery Memories List (Principal Only)
    if query_type == "memories_list":
        memories = load_gallery_memories()
        pending_cnt = sum(1 for m in memories if str(m.get("status") or "pending").lower() == "pending")
        rows = [
            [str(m.get("id") or ""), str(m.get("name") or ""), str(m.get("title") or m.get("text") or "")[:50], str(m.get("status") or "pending")]
            for m in memories[:50]
        ]
        return {
            "type": "answer",
            "reply": f"Found {len(memories)} gallery memory submission(s) ({pending_cnt} pending moderation).",
            "highlights": [{"label": "Total", "value": str(len(memories))}, {"label": "Pending", "value": str(pending_cnt)}],
            "columns": ["ID", "Author", "Caption", "Status"],
            "rows": rows,
            "suggested_followups": ["Approve all pending memories"] if pending_cnt else ["List all notices"],
        }

    # 8e. Contact Messages List (Principal Only)
    if query_type == "messages_list":
        msgs = load_contact_messages()
        msgs.sort(key=lambda x: str(x.get("timestamp") or ""), reverse=True)
        rows = [
            [str(m.get("id") or ""), str(m.get("name") or ""), str(m.get("subject") or ""), str(m.get("phone") or m.get("email") or "—"), str(m.get("message") or "")[:60]]
            for m in msgs[:50]
        ]
        return {
            "type": "answer",
            "reply": f"Found {len(msgs)} website contact message(s).",
            "highlights": [{"label": "Inbox Count", "value": str(len(msgs))}],
            "columns": ["ID", "Name", "Subject", "Contact", "Message"],
            "rows": rows,
            "suggested_followups": ["Delete all website messages"] if msgs else ["List all notices"],
        }

    # 9. School / Class Overview (default)
    notices = load_notices()
    settings = load_settings()
    classes_set = {s.get("grade") for s in scoped_students if s.get("grade")}
    iit_count = sum(1 for s in scoped_students if is_iit_eligible(s.get("grade"), s.get("section")))
    highlights = [
        {"label": "Active Students", "value": str(len(scoped_students))},
        {"label": "Classes Covered", "value": str(len(classes_set))},
        {"label": "IIT Track", "value": str(iit_count)},
        {"label": "Live Notices", "value": str(len(notices))},
    ]
    if role == "principal":
        highlights.append({"label": "Admissions", "value": "OPEN" if settings.get("admissions_open", True) else "CLOSED"})

    return {
        "type": "answer",
        "reply": (
            f"Overview for {'Vijaya Bharathi School' if role == 'principal' else _ai_teacher_scope_label(user)}: "
            f"{len(scoped_students)} active student(s) across {len(classes_set)} class(es), {len(notices)} active notice(s)."
        ),
        "highlights": highlights,
        "columns": [],
        "rows": [],
        "suggested_followups": (
            ["Today's attendance", "Class-wise pending fees", "Students below 75% attendance", "Seat availability"]
            if role == "principal"
            else ["Today's attendance in my class", "Students below 75% in my class", "Mark my section present today"]
        ),
    }


def _ai_unable_to_clear_response(field_label, extra_guidance="", followups=None):
    tail = f" {extra_guidance}" if extra_guidance else ""
    return _no_store_json({
        "type": "answer",
        "reply": f"I'm unable to do that because {field_label} is a compulsory field and cannot be cleared or left empty.{tail}",
        "highlights": [],
        "columns": [],
        "rows": [],
        "suggested_followups": followups or [],
    })


def _ai_summarize_existing_day_statuses(all_attendance, pairs_list, dates_range):
    """Inspect real attendance/holiday documents across (dates_range x pairs_list) for accurate BEFORE state & warnings."""
    holiday_cnt = 0
    saved_holiday_cnt = 0
    sunday_cnt = 0
    working_cnt = 0
    unmarked_cnt = 0
    holiday_reasons = []
    affected_items = []

    for dv in dates_range:
        for pg, ps in pairs_list:
            d_info = _resolve_date_day_status(all_attendance, pg, ps, dv)
            if d_info["isHoliday"]:
                holiday_cnt += 1
                if d_info["alreadyMarked"]:
                    saved_holiday_cnt += 1
                elif d_info["isDefaultSunday"]:
                    sunday_cnt += 1
                r_txt = str(d_info.get("holidayReason") or "School Holiday").strip()
                if r_txt and r_txt not in holiday_reasons:
                    holiday_reasons.append(r_txt)
                cur_label = f"Holiday: {r_txt}"
            elif d_info["alreadyMarked"]:
                working_cnt += 1
                cur_label = "Marked Working"
            else:
                unmarked_cnt += 1
                cur_label = "Unmarked"
            affected_items.append(f"{dv} • {pg} - Sec {ps} ({cur_label})")

    total_ops = len(dates_range) * len(pairs_list)
    reason_summary = ", ".join(holiday_reasons[:3]) if holiday_reasons else "School Holiday"
    if holiday_cnt == total_ops and total_ops > 0:
        before_status = f"Holiday ({reason_summary})"
    elif working_cnt == total_ops and total_ops > 0:
        before_status = "Marked Working Day"
    elif unmarked_cnt == total_ops and total_ops > 0:
        before_status = "Unmarked"
    else:
        parts = []
        if holiday_cnt:
            parts.append(f"{holiday_cnt} Holiday ({reason_summary})")
        if working_cnt:
            parts.append(f"{working_cnt} Working")
        if unmarked_cnt:
            parts.append(f"{unmarked_cnt} Unmarked")
        before_status = ", ".join(parts) or "Unmarked"

    return {
        "total_ops": total_ops,
        "holiday_cnt": holiday_cnt,
        "saved_holiday_cnt": saved_holiday_cnt,
        "sunday_cnt": sunday_cnt,
        "working_cnt": working_cnt,
        "unmarked_cnt": unmarked_cnt,
        "reason_summary": reason_summary,
        "before_status": before_status,
        "affected_items": affected_items,
    }


def _ai_prepare_write_preview(user, plan, raw_message, history=None):
    action_type = str(plan.get("action_type") or "").strip().lower()
    params = plan.get("params") if isinstance(plan.get("params"), dict) else {}
    role = user.get("role")
    today_ist = _ist_today_str()
    clear_req = _ai_is_clear_intent(raw_message)
    req_clear_fields = [str(f).strip() for f in (params.get("clear_fields") or []) if str(f).strip()]
    dates_range = _ai_parse_date_range(raw_message, params.get("date_from"), params.get("date_to"), default_date=params.get("date") or today_ist)

    # 1a. manage_holidays (single date OR date range, add OR remove, section/class/all classes)
    if action_type == "manage_holidays":
        holiday_remove = bool(params.get("holiday_remove"))
        holiday_reason = str(params.get("holiday_reason") or "").strip() or "School Holiday"
        apply_all = bool(params.get("apply_all_classes")) and role == "principal"

        all_students = _sort_erp_students([_ai_normalize_student_dict(s) for s in _load_erp_collection("erp_students", ERP_STUDENTS_TMP_FILE)])
        active_students = [
            s for s in all_students
            if s.get("status", "Active") == "Active"
            and (role != "teacher" or not _check_teacher_class_access(user, s.get("grade"), s.get("section")))
        ]
        all_attendance = _load_erp_collection("erp_attendance", ERP_ATTENDANCE_TMP_FILE)

        pairs_set = set()
        if apply_all:
            pairs_set = {(_stu_grade(s), _stu_section(s)) for s in active_students if _stu_grade(s) and _stu_section(s)}
            if not pairs_set:
                pairs_set = {("Class 9", "A")}
        else:
            scope = _ai_resolve_target_scope(params, raw_message, user, active_students, history=history, allow_single_from_history=False)
            if scope["status"] == "forbidden":
                return scope["response"]
            if scope["status"] == "ok":
                pairs_set = {(_stu_grade(s), _stu_section(s)) for s in scope["students"] if _stu_grade(s) and _stu_section(s)}
            else:
                rg = _normalize_erp_grade(params.get("grade")) if params.get("grade") else ""
                rs = _normalize_erp_section(params.get("section")) if params.get("section") else ""
                if role == "teacher":
                    rg = rg or str(user.get("assignedGrade") or "")
                    rs = rs or str(user.get("assignedSection") or "")
                if rg and rs:
                    pairs_set = {(rg, rs)}
                elif rg:
                    pairs_set = {(_stu_grade(s), _stu_section(s)) for s in active_students if _stu_grade(s) == rg} or {(rg, "A")}

        if not pairs_set:
            return _no_store_json({
                "type": "clarify",
                "reply": "Which class/section (or all classes) should this holiday apply to?",
                "options": [f"Mark {dates_range[0]} holiday for all classes: {holiday_reason}"],
                "highlights": [], "columns": [], "rows": [],
                "suggested_followups": [f"Mark {dates_range[0]} holiday for all classes: {holiday_reason}"],
            })

        pairs_list = sorted(pairs_set, key=lambda p: (ERP_GRADE_ORDER.get(p[0], 999), p[1]))
        if role == "teacher":
            for dv in dates_range:
                for pg, ps in pairs_list:
                    d_info = _resolve_date_day_status(all_attendance, pg, ps, dv)
                    if d_info["alreadyMarked"]:
                        return _no_store_json({"error": f"Attendance for {pg} Sec {ps} on {dv} is already locked. Only the Principal can modify it.", "reply": f"I'm unable to do that because {pg} Sec {ps} on {dv} is already submitted and locked."}, 403)

        total_ops = len(dates_range) * len(pairs_list)
        day_state = _ai_summarize_existing_day_statuses(all_attendance, pairs_list, dates_range)
        date_span = f"{dates_range[0]} to {dates_range[-1]}" if len(dates_range) > 1 else dates_range[0]

        def _format_pairs_summary(plist):
            by_g = {}
            for pg, ps in plist:
                by_g.setdefault(pg, []).append(ps)
            parts = []
            for pg in sorted(by_g.keys(), key=lambda c: ERP_GRADE_ORDER.get(c, 999)):
                secs = ", ".join(sorted(by_g[pg]))
                parts.append(f"{pg} {secs}")
            if len(parts) <= 4:
                return ", ".join(parts)
            return ", ".join(parts[:3]) + f" (+{len(parts) - 3} more classes)"

        if bool(params.get("holiday_reason_missing")) and not holiday_remove:
            return _no_store_json({
                "type": "clarify",
                "reply": f"What new holiday reason would you like to set for {date_span}?",
                "options": [
                    "Change holiday reason to Festival Holiday",
                    "Change holiday reason to Rain Holiday",
                ],
                "highlights": [], "columns": [], "rows": [],
                "suggested_followups": [
                    "Change holiday reason to Festival Holiday",
                    "Change holiday reason to Rain Holiday",
                ],
            })

        if holiday_remove and day_state["saved_holiday_cnt"] == 0:
            if day_state["sunday_cnt"] > 0:
                return _no_store_json({
                    "type": "answer",
                    "reply": f"{date_span} is a default Sunday holiday (not a saved custom holiday record).",
                    "highlights": [], "columns": [], "rows": [],
                    "suggested_followups": ["Today's attendance"],
                })
            return _no_store_json({
                "type": "answer",
                "reply": f"No saved holiday was found for {date_span} in the selected class/section(s).",
                "highlights": [], "columns": [], "rows": [],
                "suggested_followups": ["Today's attendance"],
            })

        already_holiday_all = (not holiday_remove) and (day_state["saved_holiday_cnt"] == total_ops) and total_ops > 0
        already_holiday_partial = (not holiday_remove) and (0 < day_state["holiday_cnt"] < total_ops)
        wants_reason_change = bool(params.get("holiday_reason_explicit")) or (
            any(k in raw_message.lower() for k in ("change", "update", "rename", "reason"))
            and holiday_reason.lower() != day_state["reason_summary"].lower()
        )

        if already_holiday_all and not wants_reason_change:
            sec_summary = _format_pairs_summary(pairs_list)
            date_tok = date_span if len(dates_range) > 1 else ("today" if date_span == today_ist else date_span)
            return _no_store_json({
                "type": "answer",
                "reply": (
                    f"{date_span} is already marked as a Holiday across all {len(pairs_list)} section(s) "
                    f"({sec_summary}) — Reason: {day_state['reason_summary']}."
                ),
                "highlights": [
                    {"label": "DATE", "value": date_span},
                    {"label": "CURRENT STATUS", "value": f"Holiday ({day_state['reason_summary']})"},
                    {"label": "SECTIONS", "value": f"{len(pairs_list)} ({sec_summary})"},
                ],
                "columns": [],
                "rows": [],
                "suggested_followups": (
                    [f"Remove holiday for {date_tok}", "Change holiday reason"]
                    if role == "principal"
                    else ["Today's attendance"]
                ),
            })

        if holiday_remove:
            reply_msg = f"Ready to REMOVE holiday for {date_span} across {len(pairs_list)} section(s) ({total_ops} roster-day records):"
        elif already_holiday_all:
            reply_msg = (
                f"⚠️ {date_span} is already marked as a Holiday ({day_state['reason_summary']}) across all {len(pairs_list)} section(s). "
                f"Confirm to update the holiday reason to '{holiday_reason}':"
            )
        elif already_holiday_partial:
            reply_msg = (
                f"⚠️ Note: {day_state['holiday_cnt']}/{total_ops} section-day(s) on {date_span} are already marked as Holiday ({day_state['reason_summary']}). "
                f"Confirm to apply Holiday ({holiday_reason}) across {len(pairs_list)} section(s):"
            )
        else:
            reply_msg = f"Ready to MARK holiday ({holiday_reason}) for {date_span} across {len(pairs_list)} section(s) ({total_ops} roster-day records):"

        changes_list = [
            {"field": "Date(s)", "before": date_span, "after": f"{len(dates_range)} day(s)"},
            {"field": "Target Sections", "before": day_state["before_status"], "after": "All Classes" if apply_all else ", ".join(f"{g} Sec {s}" for g, s in pairs_list[:6])},
            {"field": "Status", "before": day_state["before_status"], "after": "Cleared / Working" if holiday_remove else f"Holiday ({holiday_reason})"},
        ]
        if (already_holiday_all or already_holiday_partial) and not holiday_remove:
            changes_list.append({
                "field": "Holiday Notice",
                "before": f"Already Holiday ({day_state['reason_summary']})",
                "after": f"Will overwrite with Holiday ({holiday_reason})",
            })

        return _no_store_json({
            "type": "action_preview",
            "reply": reply_msg,
            "action_id": f"act_{uuid.uuid4().hex[:10]}",
            "action_type": "manage_holidays",
            "isDestructive": holiday_remove or total_ops > 10 or (day_state["working_cnt"] > 0 and not holiday_remove),
            "scopeBadge": f"{'BULK' if total_ops > 1 else 'SINGLE'} • {total_ops} record{'s' if total_ops != 1 else ''}",
            "affectedItems": day_state["affected_items"],
            "summary": f"{'Remove holiday' if holiday_remove else f'Mark Holiday ({holiday_reason})'} for {date_span} ({len(pairs_list)} section(s))",
            "changes": changes_list,
            "payload": {
                "mode": "remove_holidays" if holiday_remove else "mark_holidays",
                "dates": dates_range,
                "pairs": [list(p) for p in pairs_list],
                "holidayReason": holiday_reason,
                "applyAllClasses": apply_all,
            },
        })

    # 1b. clear_attendance (clear/reset submitted attendance for date(s) and section(s)/class/school)
    if action_type == "clear_attendance":
        all_students = _sort_erp_students([_ai_normalize_student_dict(s) for s in _load_erp_collection("erp_students", ERP_STUDENTS_TMP_FILE)])
        active_students = [
            s for s in all_students
            if s.get("status", "Active") == "Active"
            and (role != "teacher" or not _check_teacher_class_access(user, s.get("grade"), s.get("section")))
        ]
        scope = _ai_resolve_target_scope(params, raw_message, user, active_students, history=history, allow_single_from_history=False)
        if scope["status"] == "forbidden":
            return scope["response"]
        if scope["status"] != "ok":
            return _no_store_json({
                "type": "clarify",
                "reply": "Which class/section (or all classes) should I clear attendance records for?",
                "options": [f"Clear attendance for Class 10 A on {dates_range[0]}"],
                "highlights": [], "columns": [], "rows": [],
                "suggested_followups": [f"Clear attendance for Class 10 A on {dates_range[0]}"],
            })

        pairs_list = sorted({(_stu_grade(s), _stu_section(s)) for s in scope["students"] if _stu_grade(s) and _stu_section(s)}, key=lambda p: (ERP_GRADE_ORDER.get(p[0], 999), p[1]))
        all_attendance = _load_erp_collection("erp_attendance", ERP_ATTENDANCE_TMP_FILE)
        doc_ids_to_del = []
        affected_items = []
        for dv in dates_range:
            for pg, ps in pairs_list:
                d_info = _resolve_date_day_status(all_attendance, pg, ps, dv)
                if d_info["alreadyMarked"] and d_info.get("doc"):
                    if role == "teacher":
                        return _no_store_json({"error": f"Attendance for {pg} Sec {ps} on {dv} is already locked.", "reply": f"I'm unable to do that because {pg} Sec {ps} attendance on {dv} is submitted and locked. Only the Principal can reset it."}, 403)
                    doc_ids_to_del.append(str(d_info["doc"].get("id") or _attendance_doc_id(dv, pg, ps)))
                    affected_items.append(f"{dv} • {pg} - Sec {ps}")

        if not doc_ids_to_del:
            return _no_store_json({
                "type": "answer",
                "reply": f"No saved attendance or holiday records were found for {', '.join(dates_range)} in the selected class/section.",
                "highlights": [], "columns": [], "rows": [], "suggested_followups": ["Today's attendance"],
            })

        return _no_store_json({
            "type": "action_preview",
            "reply": f"Warning: Confirm clearing {len(doc_ids_to_del)} saved attendance record(s):",
            "action_id": f"act_{uuid.uuid4().hex[:10]}",
            "action_type": "clear_attendance",
            "isDestructive": True,
            "scopeBadge": f"{'BULK' if len(doc_ids_to_del) > 1 else 'SINGLE'} • {len(doc_ids_to_del)} record{'s' if len(doc_ids_to_del) != 1 else ''}",
            "affectedItems": affected_items,
            "summary": f"Clear {len(doc_ids_to_del)} attendance roster record(s)",
            "changes": [
                {"field": "Attendance Records", "before": f"{len(doc_ids_to_del)} saved roster(s)", "after": "Reset / Cleared"},
                {"field": "Date(s)", "before": ", ".join(dates_range[:3]), "after": "Unmarked"},
            ],
            "payload": {"docIds": doc_ids_to_del, "dates": dates_range, "count": len(doc_ids_to_del)},
        })

    # 1. mark_attendance (cross-section search FIRST, multi-section updates, date ranges, preservation)
    if action_type == "mark_attendance":
        if "attendance" in [f.lower() for f in req_clear_fields] or (clear_req and "attendance" in raw_message.lower() and not any(k in raw_message.lower() for k in ("present", "absent", "holiday"))):
            return _ai_unable_to_clear_response(
                "Attendance Status",
                "You can change a student between Present and Absent, or mark the day as a Holiday.",
            )
        day_type = str(params.get("day_type") or "working").strip().lower()
        if day_type not in ("working", "holiday"):
            day_type = "working"
        date_str = _normalize_attendance_date(params.get("date")) or today_ist
        apply_all = bool(params.get("apply_all_classes")) and role == "principal"

        # Resolve scope WITHOUT defaulting section to "A"
        req_grade = _normalize_erp_grade(params.get("grade")) if params.get("grade") else ""
        req_sec = _normalize_erp_section(params.get("section")) if params.get("section") else ""

        if role == "teacher":
            t_grade = str(user.get("assignedGrade") or "").strip()
            t_section = str(user.get("assignedSection") or "").strip().upper()
            if t_grade.upper() != "ALL":
                req_grade = t_grade
            if t_section != "ALL":
                req_sec = t_section
            if req_grade and req_sec:
                access_err = _check_teacher_class_access(user, req_grade, req_sec)
                if access_err:
                    return _no_store_json({"error": access_err[0].get("error"), "reply": access_err[0].get("error")}, access_err[1])

        all_students = _sort_erp_students([_ai_normalize_student_dict(s) for s in _load_erp_collection("erp_students", ERP_STUDENTS_TMP_FILE)])
        active_students = [
            s for s in all_students
            if s.get("status", "Active") == "Active"
            and (role != "teacher" or not _check_teacher_class_access(user, s.get("grade"), s.get("section")))
        ]
        all_attendance = _load_erp_collection("erp_attendance", ERP_ATTENDANCE_TMP_FILE)

        if day_type == "holiday":
            holiday_reason = str(params.get("holiday_reason") or "").strip() or "School Holiday"
            if apply_all:
                pairs = sorted(
                    {
                        (_stu_grade(s), _stu_section(s))
                        for s in active_students
                        if _stu_grade(s) and _stu_section(s)
                    } or {("Class 9", "A")},
                    key=lambda p: (ERP_GRADE_ORDER.get(p[0], 999), p[1]),
                )
                day_state = _ai_summarize_existing_day_statuses(all_attendance, pairs, [date_str])
                wants_reason_change = bool(params.get("holiday_reason_explicit")) or (
                    any(k in raw_message.lower() for k in ("change", "update", "rename", "reason"))
                    and holiday_reason.lower() != day_state["reason_summary"].lower()
                )
                if day_state["saved_holiday_cnt"] == len(pairs) and not wants_reason_change:
                    date_tok = "today" if date_str == today_ist else date_str
                    return _no_store_json({
                        "type": "answer",
                        "reply": f"{date_str} is already marked as a Holiday across all {len(pairs)} section(s) — Reason: {day_state['reason_summary']}.",
                        "highlights": [
                            {"label": "DATE", "value": date_str},
                            {"label": "CURRENT STATUS", "value": f"Holiday ({day_state['reason_summary']})"},
                            {"label": "SECTIONS", "value": str(len(pairs))},
                        ],
                        "columns": [],
                        "rows": [],
                        "suggested_followups": [f"Remove holiday for {date_tok}", "Change holiday reason"],
                    })
                if day_state["holiday_cnt"] == len(pairs):
                    hol_reply = (
                        f"⚠️ {date_str} is already marked as a Holiday ({day_state['reason_summary']}) across all {len(pairs)} class/section rosters. "
                        f"Confirm to update the holiday reason to '{holiday_reason}':"
                    )
                elif day_state["holiday_cnt"] > 0:
                    hol_reply = (
                        f"⚠️ Note: {day_state['holiday_cnt']}/{len(pairs)} sections on {date_str} are already marked as Holiday ({day_state['reason_summary']}). "
                        f"Confirm to mark {date_str} as a school-wide Holiday ({holiday_reason}):"
                    )
                else:
                    hol_reply = f"Ready to mark {date_str} as a school-wide Holiday ({holiday_reason}) across {len(pairs)} class/section rosters."
                return _no_store_json({
                    "type": "action_preview",
                    "reply": hol_reply,
                    "action_id": f"act_{uuid.uuid4().hex[:10]}",
                    "action_type": "mark_attendance",
                    "isDestructive": day_state["working_cnt"] > 0,
                    "affectedItems": day_state["affected_items"],
                    "summary": f"Mark Holiday ({holiday_reason}) on {date_str} for ALL {len(pairs)} classes/sections",
                    "changes": [
                        {"field": "Date", "before": date_str, "after": date_str},
                        {"field": "Day Type", "before": day_state["before_status"], "after": f"Holiday ({holiday_reason})"},
                        {"field": "Scope", "before": day_state["before_status"], "after": f"{len(pairs)} Class/Section Rosters"},
                    ],
                    "payload": {
                        "dayType": "holiday",
                        "date": date_str,
                        "holidayReason": holiday_reason,
                        "applyAllClasses": True,
                        "grade": req_grade or "Class 9",
                        "section": req_sec or "A",
                    },
                })

            if not req_grade or not req_sec:
                return _no_store_json({
                    "type": "clarify",
                    "reply": "Please specify the Class and Section (or say 'all classes') to mark a holiday.",
                    "options": [f"Mark {date_str} holiday for all classes: School Holiday"],
                    "highlights": [],
                    "columns": [],
                    "rows": [],
                    "suggested_followups": [f"Mark {date_str} holiday for all classes: School Holiday"],
                })

            day_info = _resolve_date_day_status(all_attendance, req_grade, req_sec, date_str)
            if role == "teacher" and day_info["alreadyMarked"]:
                err_txt = "Attendance for this date is already submitted and locked. Only the Principal can modify it."
                return _no_store_json({"error": err_txt, "reply": err_txt}, 403)

            before_state = f"Holiday ({day_info['holidayReason']})" if day_info["isHoliday"] else ("Marked Working Day" if day_info["alreadyMarked"] else "Not Marked")
            single_hol_reply = (
                f"⚠️ {req_grade} - Section {req_sec} on {date_str} is already marked as a Holiday ({day_info['holidayReason']}). Confirm only if you want to update it to Holiday ({holiday_reason})."
                if day_info["isHoliday"]
                else f"Ready to mark {req_grade} - Section {req_sec} on {date_str} as Holiday ({holiday_reason})."
            )
            return _no_store_json({
                "type": "action_preview",
                "reply": single_hol_reply,
                "action_id": f"act_{uuid.uuid4().hex[:10]}",
                "action_type": "mark_attendance",
                "isDestructive": day_info["alreadyMarked"] and not day_info["isHoliday"],
                "summary": f"Mark {req_grade} - Section {req_sec} on {date_str} as Holiday: {holiday_reason}",
                "changes": [
                    {"field": "Class & Section", "before": before_state, "after": f"{req_grade} - Section {req_sec}"},
                    {"field": "Day Status", "before": before_state, "after": f"Holiday ({holiday_reason})"},
                ],
                "payload": {
                    "dayType": "holiday",
                    "grade": req_grade,
                    "section": req_sec,
                    "date": date_str,
                    "holidayReason": holiday_reason,
                    "applyAllClasses": False,
                },
            })

        # Working day roll call across ALL permitted sections first
        scope_students = [
            s for s in active_students
            if (not req_grade or _stu_grade(s) == req_grade)
            and (not req_sec or _stu_section(s) == req_sec)
        ]
        if not scope_students:
            scope_desc = _ai_describe_search_scope(scope_students, req_grade, req_sec)
            return _no_store_json({
                "type": "clarify",
                "reply": f"No active students found in {scope_desc}. Add students first before marking attendance.",
                "options": [],
                "highlights": [],
                "columns": [],
                "rows": [],
                "suggested_followups": ["Today's attendance"],
            })

        absent_targets = [str(x).strip() for x in (params.get("absent_students") or []) if str(x).strip()]
        present_targets = [str(x).strip() for x in (params.get("present_students") or []) if str(x).strip()]
        mark_all = _normalize_attendance_status(params.get("mark_all_status"))

        if not mark_all and not absent_targets and not present_targets:
            return _no_store_json({
                "type": "clarify",
                "reply": "Please specify which student(s) to mark absent or present, or say 'Mark everyone present today'.",
                "options": ["Mark everyone present today"],
                "highlights": [],
                "columns": [],
                "rows": [],
                "suggested_followups": ["Mark everyone present today"],
            })

        # Resolve every target student across the permitted scope
        resolved_updates = []  # list of (student_dict, target_status)
        for target_status, target_list in (("Absent", absent_targets), ("Present", present_targets)):
            for q_item in target_list:
                search_res = find_matching_students(
                    scope_students,
                    query=q_item,
                    grade=req_grade,
                    section=req_sec,
                )
                matches = search_res["matches"]
                if len(matches) == 0:
                    return _no_store_json(
                        _ai_format_no_student_match(
                            q_item,
                            search_res,
                            attendance_status=target_status,
                            date_str=date_str,
                        )
                    )
                if len(matches) > 1:
                    return _no_store_json(
                        _ai_format_student_disambiguation(
                            matches,
                            q_item,
                            attendance_status=target_status,
                            date_str=date_str,
                        )
                    )
                resolved_updates.append((matches[0], target_status))

        # Group active students by (grade, section)
        students_by_pair = {}
        for stu in scope_students:
            pair = (_stu_grade(stu), _stu_section(stu))
            if pair[0] and pair[1]:
                students_by_pair.setdefault(pair, []).append(stu)

        if mark_all:
            affected_pairs = sorted(students_by_pair.keys(), key=lambda p: (ERP_GRADE_ORDER.get(p[0], 999), p[1]))
        else:
            pair_set = {(_stu_grade(stu), _stu_section(stu)) for stu, _ in resolved_updates}
            affected_pairs = sorted(pair_set, key=lambda p: (ERP_GRADE_ORDER.get(p[0], 999), p[1]))

        updates_by_pair = {}
        for stu, st_val in resolved_updates:
            pair = (_stu_grade(stu), _stu_section(stu))
            updates_by_pair.setdefault(pair, {})[_stu_adm(stu)] = (stu, st_val)

        section_updates = []
        changes = []
        all_whatsapp_alerts = []
        total_present = 0
        total_absent = 0
        holiday_conflict_sections = []

        for g_item, s_item in affected_pairs:
            day_info = _resolve_date_day_status(all_attendance, g_item, s_item, date_str)
            if role == "teacher" and day_info["alreadyMarked"]:
                err_txt = f"Attendance for {g_item} - Section {s_item} on {date_str} is already submitted and locked. Only the Principal can modify it."
                return _no_store_json({"error": err_txt, "reply": err_txt}, 403)
            if day_info["isHoliday"]:
                holiday_conflict_sections.append(
                    f"{g_item} - Sec {s_item} ({day_info['holidayReason'] or 'Holiday'})"
                )

            cls_students = students_by_pair.get((g_item, s_item), [])
            if not cls_students:
                continue

            existing_records = ((day_info["doc"] or {}).get("records") or {}) if (day_info["alreadyMarked"] and not day_info["isHoliday"]) else {}
            next_records = {}
            for stu in cls_students:
                adm = _stu_adm(stu)
                if mark_all:
                    next_records[adm] = mark_all
                elif day_info["alreadyMarked"] and not day_info["isHoliday"]:
                    prev = _normalize_attendance_status(existing_records.get(adm))
                    next_records[adm] = prev or "Present"
                else:
                    next_records[adm] = "Present"

            pair_overrides = updates_by_pair.get((g_item, s_item), {})
            for adm, (stu_obj, target_st) in pair_overrides.items():
                next_records[adm] = target_st

            p_cnt = sum(1 for v in next_records.values() if v == "Present")
            a_cnt = sum(1 for v in next_records.values() if v == "Absent")
            total_present += p_cnt
            total_absent += a_cnt

            absent_objs = [s for s in cls_students if next_records.get(_stu_adm(s)) == "Absent"]
            all_whatsapp_alerts.extend(_ai_build_whatsapp_alerts(absent_objs, g_item, s_item, date_str))

            note_mode = (
                f"All marked {mark_all}"
                if mark_all and not pair_overrides
                else (
                    "Existing section statuses preserved"
                    if (day_info["alreadyMarked"] and not day_info["isHoliday"])
                    else "Unmarked today: others marked Present"
                )
            )
            before_sec_str = (
                f"Holiday ({day_info['holidayReason'] or 'Holiday'})"
                if day_info["isHoliday"]
                else (
                    f"Marked ({len(cls_students)} students)"
                    if day_info["alreadyMarked"]
                    else f"Unmarked ({len(cls_students)} students)"
                )
            )
            changes.append({
                "field": f"{g_item} - Sec {s_item} ({date_str})",
                "before": before_sec_str,
                "after": f"{p_cnt} Present, {a_cnt} Absent ({note_mode})",
            })
            for adm, (stu_obj, target_st) in pair_overrides.items():
                prev_st = (
                    f"Holiday ({day_info['holidayReason'] or 'Holiday'})"
                    if day_info["isHoliday"]
                    else (_normalize_attendance_status(existing_records.get(adm)) if day_info["alreadyMarked"] else "Unmarked")
                )
                changes.append({
                    "field": f"{_stu_name(stu_obj)} (Roll {_stu_roll(stu_obj) or '—'}, {g_item} - Sec {s_item})",
                    "before": prev_st or "Unmarked",
                    "after": target_st,
                })

            section_updates.append({
                "dayType": "working",
                "grade": g_item,
                "section": s_item,
                "date": date_str,
                "records": next_records,
            })

        if not section_updates:
            return _no_store_json({
                "type": "clarify",
                "reply": "No matching class sections were found to update attendance.",
                "options": [],
                "highlights": [],
                "columns": [],
                "rows": [],
                "suggested_followups": ["Today's attendance"],
            })

        if holiday_conflict_sections:
            changes.insert(0, {
                "field": "Holiday Conflict Warning",
                "before": "; ".join(holiday_conflict_sections[:4]) + ("..." if len(holiday_conflict_sections) > 4 else ""),
                "after": "Will overwrite Holiday with Working-Day Attendance",
            })

        alerts_ready = sum(1 for a in all_whatsapp_alerts if a["hasPhone"])
        if all_whatsapp_alerts:
            changes.append({
                "field": "WhatsApp Absent Alerts",
                "before": "—",
                "after": f"{alerts_ready}/{len(all_whatsapp_alerts)} absent student(s) have parent phone for 1-tap WhatsApp alert",
            })

        if len(dates_range) > 1:
            expanded_updates = []
            for d_item in dates_range:
                for u in section_updates:
                    expanded_updates.append({**u, "date": d_item})
            section_updates = expanded_updates

        total_records = len(section_updates)
        affected_preview = [f"{u['date']} • {u['grade']} Sec {u['section']}" for u in section_updates]
        hol_warn_prefix = (
            f"⚠️ Warning: {date_str} is currently marked as a Holiday ({holiday_conflict_sections[0]}). Applying working-day attendance will overwrite the holiday status. "
            if holiday_conflict_sections
            else ""
        )

        if len(section_updates) == 1:
            only_sec = section_updates[0]
            summary_str = (
                f"Save attendance for {only_sec['grade']} - Sec {only_sec['section']} ({date_str}): "
                f"{total_present} Present, {total_absent} Absent"
            )
            payload_out = {
                "dayType": "working",
                "grade": only_sec["grade"],
                "section": only_sec["section"],
                "date": date_str,
                "records": only_sec["records"],
                "section_updates": section_updates,
            }
            reply_out = f"{hol_warn_prefix}Here is the attendance plan for {only_sec['grade']} - Section {only_sec['section']} on {date_str}:"
        else:
            sec_labels = ", ".join(f"{u['grade']} Sec {u['section']}" for u in section_updates[:6])
            if len(section_updates) > 6:
                sec_labels += f" +{len(section_updates) - 6} more"
            date_span = f"{dates_range[0]} to {dates_range[-1]}" if len(dates_range) > 1 else date_str
            summary_str = f"Save attendance across {len(section_updates)} section-day(s) ({sec_labels}) for {date_span}"
            payload_out = {
                "dayType": "working",
                "date": date_str,
                "section_updates": section_updates,
            }
            reply_out = f"{hol_warn_prefix}Here is the multi-section attendance plan for {date_span} ({len(section_updates)} section-day entries):"

        return _no_store_json({
            "type": "action_preview",
            "reply": reply_out,
            "action_id": f"act_{uuid.uuid4().hex[:10]}",
            "action_type": "mark_attendance",
            "isDestructive": len(section_updates) > 10 or bool(holiday_conflict_sections),
            "scopeBadge": f"{'BULK' if total_records > 1 else 'SINGLE'} • {total_records} roster{'s' if total_records != 1 else ''}",
            "affectedItems": affected_preview if total_records > 1 else [],
            "summary": summary_str,
            "changes": changes[:30],
            "whatsapp_alerts": all_whatsapp_alerts,
            "payload": payload_out,
        })

    # 2a. clear_marks (clear/reset entered marks for single or bulk scope)
    if action_type == "clear_marks":
        exam_name = _canonical_exam_name(params.get("exam_name") or "FA-1")
        subj_raw = "" if bool(params.get("all_subjects")) else str(params.get("subject") or "").strip()
        all_students = _sort_erp_students([_ai_normalize_student_dict(s) for s in _load_erp_collection("erp_students", ERP_STUDENTS_TMP_FILE)])
        active_students = [
            s for s in all_students
            if s.get("status", "Active") == "Active"
            and (role != "teacher" or not _check_teacher_class_access(user, s.get("grade"), s.get("section")))
        ]
        scope = _ai_resolve_target_scope(params, raw_message, user, active_students, history=history)
        if scope["status"] != "ok":
            return scope.get("response") or _no_store_json({
                "type": "clarify",
                "reply": f"Which student, section, or class should I clear {exam_name} marks for?",
                "options": [f"Clear {exam_name} Mathematics marks for Class 10 A"],
                "highlights": [], "columns": [], "rows": [],
                "suggested_followups": [f"Clear {exam_name} Mathematics marks for Class 10 A"],
            })

        target_students = scope["students"]
        adm_set = {_stu_adm(s) for s in target_students}
        all_exams = _load_erp_collection("erp_exams", ERP_EXAMS_TMP_FILE)
        docs_affected = []
        removed_count = 0
        req_subj_canon = _canonical_subject_name(subj_raw) if subj_raw else ""

        for edoc in all_exams:
            if str(edoc.get("examName") or "").strip().lower() != exam_name.lower():
                continue
            if req_subj_canon and str(edoc.get("subject") or "").strip().lower() != req_subj_canon.lower():
                continue
            mmap = edoc.get("marks") or {}
            hits = [k for k in mmap.keys() if str(k).strip().upper() in adm_set]
            if hits:
                removed_count += len(hits)
                docs_affected.append({"docId": str(edoc.get("id") or ""), "examName": edoc.get("examName"), "grade": edoc.get("grade"), "section": edoc.get("section"), "subject": edoc.get("subject"), "hits": len(hits)})

        if removed_count == 0:
            return _no_store_json({
                "type": "answer",
                "reply": f"No saved {exam_name} {req_subj_canon or ''} marks entries were found for {scope['scope_label']}.",
                "highlights": [], "columns": [], "rows": [], "suggested_followups": [f"{exam_name} marks summary"],
            })

        return _no_store_json({
            "type": "action_preview",
            "reply": f"Warning: Confirm clearing {removed_count} {exam_name} mark entries ({scope['scope_label']}):",
            "action_id": f"act_{uuid.uuid4().hex[:10]}",
            "action_type": "clear_marks",
            "isDestructive": True,
            "scopeBadge": f"{'BULK' if removed_count > 1 else 'SINGLE'} • {removed_count} entries",
            "affectedItems": [f"{d['grade']} Sec {d['section']} • {d['subject']} ({d['hits']} students)" for d in docs_affected],
            "summary": f"Clear {removed_count} {exam_name} {req_subj_canon or 'all-subject'} mark entries ({scope['scope_label']})",
            "changes": [
                {"field": "Target Scope", "before": scope["scope_label"], "after": f"{removed_count} mark entries cleared"},
                {"field": "Exam / Subject", "before": f"{exam_name} • {req_subj_canon or 'All Subjects'}", "after": "Cleared"},
            ],
            "payload": {
                "examName": exam_name,
                "subject": req_subj_canon,
                "admissionNos": sorted(adm_set),
            },
        })

    # 2. update_marks (single, multi-student, bulk section/class, and +/- grace delta)
    if action_type == "update_marks":
        if any(f.lower() in ("marks", "mark", "score", "examscore", "internalscore") for f in req_clear_fields) or (
            clear_req and any(k in raw_message.lower() for k in ("mark", "marks", "score"))
        ):
            return _ai_unable_to_clear_response(
                "Exam Marks",
                "Scores cannot be left blank—you can enter a numeric score, mark the student Absent, or ask to 'Clear FA-1 marks for Class 10 A' to reset saved entries.",
            )
        exam_name = _canonical_exam_name(params.get("exam_name") or "FA-1")
        score_delta = params.get("score_delta")
        updates_in = params.get("marks_updates") if isinstance(params.get("marks_updates"), list) else []

        all_students = _sort_erp_students([_ai_normalize_student_dict(s) for s in _load_erp_collection("erp_students", ERP_STUDENTS_TMP_FILE)])
        active_students = [
            s for s in all_students
            if s.get("status", "Active") == "Active"
            and (role != "teacher" or not _check_teacher_class_access(user, s.get("grade"), s.get("section")))
        ]
        all_exams = _load_erp_collection("erp_exams", ERP_EXAMS_TMP_FILE)

        # Branch A: Bulk score_delta (e.g. "+2 grace marks") OR Bulk uniform score across target scope
        is_bulk_uniform = score_delta is not None or (
            len(updates_in) == 1
            and isinstance(updates_in[0], dict)
            and not str(updates_in[0].get("student") or "").strip()
            and not params.get("admission_no")
            and not params.get("student_query")
        )
        if is_bulk_uniform:
            subj_raw = str((updates_in[0].get("subject") if updates_in and isinstance(updates_in[0], dict) else "") or params.get("subject") or "").strip()
            if not subj_raw:
                return _no_store_json({
                    "type": "clarify",
                    "reply": f"Please specify which subject in {exam_name} you want to update marks for (e.g., Mathematics, English, Telugu, Science).",
                    "options": [f"Add 2 grace marks in {exam_name} Mathematics for Class 10 A"],
                    "highlights": [], "columns": [], "rows": [],
                    "suggested_followups": [f"{exam_name} marks summary"],
                })
            scope = _ai_resolve_target_scope(params, raw_message, user, active_students, history=history)
            if scope["status"] != "ok":
                return scope.get("response") or _no_store_json({
                    "type": "clarify",
                    "reply": f"Which student, section, or class should I update {exam_name} {subj_raw} marks for?",
                    "options": [], "highlights": [], "columns": [], "rows": [], "suggested_followups": [],
                })

            resolved_entries = []
            affected_items = []
            for stu in scope["students"]:
                stu_g = _stu_grade(stu)
                stu_s = _stu_section(stu)
                scheme = _get_subject_scheme(exam_name, stu_g, stu_s, subj_raw)
                if not scheme["eligible"]:
                    return _no_store_json({"type": "answer", "reply": f"I'm unable to do that because {scheme['error']}", "highlights": [], "columns": [], "rows": [], "suggested_followups": []})
                adm = _stu_adm(stu)
                existing_doc = next(
                    (d for d in all_exams if str(d.get("examName") or "").strip().lower() == exam_name.lower() and d.get("grade") == stu_g and str(d.get("section") or "A").upper() == stu_s and str(d.get("subject") or "").strip().lower() == scheme["subject"].lower()),
                    None,
                )
                prev_raw = ((existing_doc or {}).get("marks") or {}).get(adm)
                prev_ex, prev_in, prev_tot, prev_ab = _extract_subject_scores(prev_raw, scheme)

                if score_delta is not None:
                    if prev_ab:
                        continue
                    base_tot = float(prev_tot or 0.0)
                    tot_v = round(base_tot + float(score_delta), 1)
                    err = _validate_mark_range(f"{stu.get('studentName')} ({adm}) {scheme['subject']} marks", tot_v, scheme["totalMax"])
                    if err:
                        return _no_store_json({"type": "answer", "reply": f"I'm unable to do that because {err}", "highlights": [], "columns": [], "rows": [], "suggested_followups": []})
                    ex_v = round(min(tot_v, scheme["examMax"]), 1) if scheme["hasInternals"] else tot_v
                    in_v = round(min(scheme["internalMax"], max(0.0, tot_v - ex_v)), 1) if scheme["hasInternals"] else 0.0
                    absent = False
                else:
                    item0 = updates_in[0]
                    absent = bool(item0.get("absent"))
                    raw_s = item0.get("score") if item0.get("score") is not None else item0.get("examScore")
                    if absent:
                        ex_v, in_v, tot_v = None, None, None
                    else:
                        try:
                            tot_v = round(float(raw_s), 1)
                        except (TypeError, ValueError):
                            return _no_store_json({"type": "answer", "reply": "Invalid numeric marks provided.", "highlights": [], "columns": [], "rows": [], "suggested_followups": []})
                        err = _validate_mark_range(f"{scheme['subject']} marks", tot_v, scheme["totalMax"])
                        if err:
                            return _no_store_json({"type": "answer", "reply": f"I'm unable to do that because {err}", "highlights": [], "columns": [], "rows": [], "suggested_followups": []})
                        ex_v = round(min(tot_v, scheme["examMax"]), 1) if scheme["hasInternals"] else tot_v
                        in_v = round(min(scheme["internalMax"], max(0.0, tot_v - ex_v)), 1) if scheme["hasInternals"] else 0.0

                before_val = "AB" if prev_ab else (f"{prev_tot}" if prev_tot is not None else "—")
                after_val = "AB" if absent else f"{tot_v}/{int(scheme['totalMax'])}"
                affected_items.append(f"{stu.get('studentName')} ({adm}): {before_val} → {after_val}")
                resolved_entries.append({
                    "admissionNo": adm,
                    "studentName": str(stu.get("studentName") or ""),
                    "grade": stu_g,
                    "section": stu_s,
                    "examName": exam_name,
                    "subject": scheme["subject"],
                    "examScore": ex_v,
                    "internalScore": in_v,
                    "score": tot_v,
                    "absent": absent,
                })

            if not resolved_entries:
                return _no_store_json({"type": "answer", "reply": "No eligible students were updated (students marked Absent were skipped for grace adjustment).", "highlights": [], "columns": [], "rows": [], "suggested_followups": []})

            op_desc = (f"{'+' if float(score_delta) >= 0 else ''}{score_delta} grace marks" if score_delta is not None else ("Absent" if resolved_entries[0]["absent"] else f"{resolved_entries[0]['score']} marks"))
            return _no_store_json({
                "type": "action_preview",
                "reply": f"Ready to update {exam_name} {resolved_entries[0]['subject']} marks ({op_desc}) for {len(resolved_entries)} student(s):",
                "action_id": f"act_{uuid.uuid4().hex[:10]}",
                "action_type": "update_marks",
                "isDestructive": len(resolved_entries) > 10,
                "scopeBadge": f"{'BULK' if len(resolved_entries) > 1 else 'SINGLE'} • {len(resolved_entries)} student(s)",
                "affectedItems": affected_items,
                "summary": f"Update {exam_name} {resolved_entries[0]['subject']} ({op_desc}) across {scope['scope_label']}",
                "changes": [
                    {"field": "Target Scope", "before": scope["scope_label"], "after": f"{len(resolved_entries)} student(s)"},
                    {"field": f"{exam_name} {resolved_entries[0]['subject']}", "before": "Existing marks", "after": op_desc},
                ],
                "payload": {"examName": exam_name, "entries": resolved_entries},
            })

        if not updates_in:
            return _no_store_json({
                "type": "answer",
                "reply": "Please specify the student(s) or class, exam (e.g., FA-1 or SA-1), subject, and marks — for example: 'Update FA-1 Mathematics marks for Aarav to 22' or 'Add 2 grace marks in FA-1 Maths for Class 10 A'.",
                "highlights": [],
                "columns": [],
                "rows": [],
                "suggested_followups": ["FA-1 marks summary"],
            })

        grade_in = _normalize_erp_grade(params.get("grade")) if params.get("grade") else ""
        sec_in = _normalize_erp_section(params.get("section")) if params.get("section") else ""

        resolved_entries = []
        changes = []
        for item in updates_in:
            if not isinstance(item, dict):
                continue
            stu_q = str(item.get("student") or params.get("student_query") or params.get("admission_no") or "").strip()
            search_res = find_matching_students(
                active_students,
                query=stu_q,
                admission_no=params.get("admission_no"),
                roll_no=params.get("roll_no"),
                grade=grade_in,
                section=sec_in,
            )
            matches = search_res["matches"]
            if len(matches) > 1:
                return _no_store_json(_ai_format_student_disambiguation(matches, stu_q, action_hint=f"Update {exam_name} {params.get('subject') or 'marks'} for"))
            if not matches:
                return _no_store_json(_ai_format_no_student_match(stu_q, search_res, action_hint=f"Update {exam_name} marks for"))
            stu = matches[0]

            stu_g = str(stu.get("grade") or "")
            stu_s = str(stu.get("section") or "A").upper()
            scope_err = _verify_student_class_scope(user, stu, stu_g, stu_s)
            if scope_err:
                return _no_store_json({"error": scope_err[0].get("error"), "reply": scope_err[0].get("error")}, scope_err[1])

            subj_raw = str(item.get("subject") or params.get("subject") or "").strip()
            if not subj_raw:
                return _no_store_json({
                    "type": "answer",
                    "reply": f"Please specify which subject marks to update for {stu.get('studentName')} in {exam_name}.",
                    "highlights": [],
                    "columns": [],
                    "rows": [],
                    "suggested_followups": [],
                })
            scheme = _get_subject_scheme(exam_name, stu_g, stu_s, subj_raw)
            if not scheme["eligible"]:
                return _no_store_json({
                    "type": "answer",
                    "reply": scheme["error"],
                    "highlights": [],
                    "columns": [],
                    "rows": [],
                    "suggested_followups": [],
                })

            absent = bool(item.get("absent"))
            exam_score = item.get("examScore")
            internal_score = item.get("internalScore")
            total_score = item.get("score")

            if not absent:
                if scheme["hasInternals"]:
                    if exam_score is not None:
                        try:
                            ex_v = round(float(exam_score), 1)
                            in_v = round(float(internal_score or 0.0), 1)
                        except (TypeError, ValueError):
                            return _no_store_json({"type": "answer", "reply": "Invalid numeric marks provided.", "highlights": [], "columns": [], "rows": [], "suggested_followups": []})
                        err1 = _validate_mark_range(f"{scheme['subject']} Exam marks", ex_v, scheme["examMax"])
                        err2 = _validate_mark_range(f"{scheme['subject']} Internal marks", in_v, scheme["internalMax"])
                        if err1 or err2:
                            return _no_store_json({"type": "answer", "reply": err1 or err2, "highlights": [], "columns": [], "rows": [], "suggested_followups": []})
                        exam_score, internal_score, total_score = ex_v, in_v, round(ex_v + in_v, 1)
                    elif total_score is not None:
                        try:
                            tot_v = round(float(total_score), 1)
                        except (TypeError, ValueError):
                            return _no_store_json({"type": "answer", "reply": "Invalid numeric marks provided.", "highlights": [], "columns": [], "rows": [], "suggested_followups": []})
                        err = _validate_mark_range(f"{scheme['subject']} marks", tot_v, scheme["totalMax"])
                        if err:
                            return _no_store_json({"type": "answer", "reply": err, "highlights": [], "columns": [], "rows": [], "suggested_followups": []})
                        exam_score = round(min(tot_v, scheme["examMax"]), 1)
                        internal_score = round(min(scheme["internalMax"], max(0.0, tot_v - exam_score)), 1)
                        total_score = tot_v
                    else:
                        return _no_store_json({"type": "answer", "reply": f"Please provide the marks (0–{int(scheme['totalMax'])}) for {scheme['subject']}.", "highlights": [], "columns": [], "rows": [], "suggested_followups": []})
                else:
                    raw_s = total_score if total_score is not None else exam_score
                    if raw_s is None:
                        return _no_store_json({"type": "answer", "reply": f"Please provide the marks (0–{int(scheme['totalMax'])}) for {scheme['subject']}.", "highlights": [], "columns": [], "rows": [], "suggested_followups": []})
                    try:
                        tot_v = round(float(raw_s), 1)
                    except (TypeError, ValueError):
                        return _no_store_json({"type": "answer", "reply": "Invalid numeric marks provided.", "highlights": [], "columns": [], "rows": [], "suggested_followups": []})
                    err = _validate_mark_range(f"{scheme['subject']} marks", tot_v, scheme["totalMax"])
                    if err:
                        return _no_store_json({"type": "answer", "reply": err, "highlights": [], "columns": [], "rows": [], "suggested_followups": []})
                    exam_score, internal_score, total_score = tot_v, 0.0, tot_v

            adm = str(stu.get("admissionNo") or "").strip().upper()
            existing_doc = next(
                (
                    d for d in all_exams
                    if str(d.get("examName") or "").strip().lower() == exam_name.lower()
                    and d.get("grade") == stu_g
                    and str(d.get("section") or "A").upper() == stu_s
                    and str(d.get("subject") or "").strip().lower() == scheme["subject"].lower()
                ),
                None,
            )
            prev_raw = ((existing_doc or {}).get("marks") or {}).get(adm)
            _, _, prev_tot, prev_ab = _extract_subject_scores(prev_raw, scheme)
            before_val = "AB" if prev_ab else (f"{prev_tot}/{int(scheme['totalMax'])}" if prev_tot is not None else "Not entered")
            after_val = "AB" if absent else f"{total_score}/{int(scheme['totalMax'])}"

            changes.append({
                "field": f"{stu.get('studentName')} ({adm}) • {exam_name} {scheme['subject']}",
                "before": before_val,
                "after": after_val,
            })
            resolved_entries.append({
                "admissionNo": adm,
                "studentName": str(stu.get("studentName") or ""),
                "grade": stu_g,
                "section": stu_s,
                "examName": exam_name,
                "subject": scheme["subject"],
                "examScore": None if absent else exam_score,
                "internalScore": None if absent else internal_score,
                "score": None if absent else total_score,
                "absent": absent,
            })

        return _no_store_json({
            "type": "action_preview",
            "reply": f"Ready to update {len(resolved_entries)} {exam_name} mark entry/entries:",
            "action_id": f"act_{uuid.uuid4().hex[:10]}",
            "action_type": "update_marks",
            "summary": f"Update {exam_name} marks ({len(resolved_entries)} entry/entries)",
            "changes": changes,
            "payload": {"examName": exam_name, "entries": resolved_entries},
        })

    # 3. post_notice (Principal Only — supports 1 or multiple notices)
    if action_type == "post_notice":
        notices_batch = params.get("notices_to_post") if isinstance(params.get("notices_to_post"), list) else []
        if notices_batch and len(notices_batch) > 1:
            clean_batch = []
            affected_items = []
            for nb in notices_batch:
                if not isinstance(nb, dict):
                    continue
                t = str(nb.get("title") or "").strip()
                d = str(nb.get("description") or "").strip() or t
                c = str(nb.get("category") or params.get("notice_category") or "CIRCULAR").strip().upper()
                if c not in ("CIRCULAR", "HOLIDAY", "EVENT", "URGENT", "EXAM"):
                    c = "CIRCULAR"
                dv = _normalize_attendance_date(nb.get("date") or params.get("notice_date")) or today_ist
                if t:
                    clean_batch.append({"category": c, "title": t, "description": d, "date": dv})
                    affected_items.append(f"[{c} • {dv}] {t}")
            if clean_batch:
                return _no_store_json({
                    "type": "action_preview",
                    "reply": f"Ready to publish {len(clean_batch)} notice(s) to the live Website & ERP Notice Board:",
                    "action_id": f"act_{uuid.uuid4().hex[:10]}",
                    "action_type": "post_notice",
                    "scopeBadge": f"BULK • {len(clean_batch)} notices",
                    "affectedItems": affected_items,
                    "summary": f"Publish {len(clean_batch)} notices to Notice Board",
                    "changes": [{"field": "Bulk Notices", "before": "—", "after": f"{len(clean_batch)} notice(s) queued"}],
                    "payload": {"notices": clean_batch},
                })

        title = str(params.get("notice_title") or "").strip()
        desc = str(params.get("notice_description") or "").strip() or title
        category = str(params.get("notice_category") or "CIRCULAR").strip().upper()
        if category not in ("CIRCULAR", "HOLIDAY", "EVENT", "URGENT", "EXAM"):
            category = "CIRCULAR"
        date_val = _normalize_attendance_date(params.get("notice_date")) or today_ist

        if not title or len(title) < 3:
            return _no_store_json({
                "type": "clarify",
                "reply": "What should the notice title and message be? For example: 'Post a holiday notice for 2026-12-25: Christmas Holiday - School will remain closed tomorrow.'",
                "options": ["Post a holiday notice tomorrow: Heavy Rain Holiday"],
                "highlights": [],
                "columns": [],
                "rows": [],
                "suggested_followups": ["Post a holiday notice tomorrow: Heavy Rain Holiday"],
            })

        return _no_store_json({
            "type": "action_preview",
            "reply": "Here is the notice I will publish to the live Website & ERP Notice Board:",
            "action_id": f"act_{uuid.uuid4().hex[:10]}",
            "action_type": "post_notice",
            "summary": f"Publish {category} notice '{title}' ({date_val})",
            "changes": [
                {"field": "Category", "before": "—", "after": category},
                {"field": "Date", "before": "—", "after": date_val},
                {"field": "Title", "before": "(New Notice)", "after": title},
                {"field": "Message", "before": "—", "after": desc},
            ],
            "payload": {"category": category, "title": title, "description": desc, "date": date_val},
        })

    # 3b. edit_notice (Principal Only)
    if action_type == "edit_notice":
        notices = load_notices()
        if not notices:
            return _no_store_json({
                "type": "answer",
                "reply": "There are no active notices to edit.",
                "highlights": [],
                "columns": [],
                "rows": [],
                "suggested_followups": ["Post a holiday notice"],
            })

        nid = str(params.get("notice_id") or "").strip()
        n_idx = params.get("notice_index")
        ntitle = str(params.get("notice_title") or "").strip().lower()
        matches = []
        if nid:
            matches = [n for n in notices if str(n.get("id") or "") == nid]
        elif n_idx is not None:
            try:
                idx_int = int(n_idx)
                if 1 <= idx_int <= len(notices):
                    matches = [notices[idx_int - 1]]
            except (TypeError, ValueError):
                pass
        elif ntitle:
            exact = [n for n in notices if str(n.get("title") or "").strip().lower() == ntitle]
            matches = exact if exact else [n for n in notices if ntitle in str(n.get("title") or "").lower()]

        if len(matches) != 1:
            rows = [[str(i), str(n.get("date") or ""), str(n.get("category") or ""), str(n.get("title") or "")] for i, n in enumerate(notices, start=1)]
            return _no_store_json({
                "type": "clarify",
                "reply": (
                    f"Multiple notices matched '{ntitle}'. Which notice number would you like to edit?"
                    if len(matches) > 1
                    else "Which notice would you like to edit? Pick a number or title below and tell me the new text:"
                ),
                "options": [f"Edit notice {i}: Updated text" for i in range(1, min(len(notices), 3) + 1)],
                "highlights": [{"label": "Active Notices", "value": str(len(notices))}],
                "columns": ["#", "Date", "Category", "Title"],
                "rows": rows,
                "suggested_followups": [f"Edit notice 1: {notices[0].get('title')} - Updated details"],
            })

        target = matches[0]
        notice_clear_fields = [f.lower() for f in req_clear_fields]
        compulsory_notice_map = {"title": "Notice Title", "new_title": "Notice Title", "date": "Notice Date", "notice_date": "Notice Date", "category": "Notice Category", "notice_category": "Notice Category"}
        for ncf in notice_clear_fields:
            if ncf in compulsory_notice_map:
                return _ai_unable_to_clear_response(
                    compulsory_notice_map[ncf],
                    "You can replace it with a new value or delete the notice instead.",
                    followups=[f"Delete notice '{target.get('title')}'"],
                )

        new_title = str(params.get("new_title") or "").strip()
        new_desc = str(params.get("notice_description") or "").strip()
        new_cat = str(params.get("notice_category") or "").strip().upper()
        new_date = _normalize_attendance_date(params.get("notice_date")) if params.get("notice_date") else ""
        clear_notice_desc = any(f in ("description", "notice_description", "content", "message", "body", "details") for f in notice_clear_fields)

        updates = {}
        changes = []
        if new_title and new_title != str(target.get("title") or ""):
            updates["title"] = new_title
            changes.append({"field": "Title", "before": str(target.get("title") or ""), "after": new_title})
        if clear_notice_desc:
            old_desc = str(target.get("description") or target.get("content") or "").strip()
            if not old_desc:
                return _no_store_json({
                    "type": "answer",
                    "reply": f"The message/description for notice '{target.get('title')}' is already empty (—).",
                    "highlights": [],
                    "columns": [],
                    "rows": [],
                    "suggested_followups": ["List all notices"],
                })
            updates["description"] = ""
            updates["content"] = ""
            changes.append({"field": "Message", "before": old_desc, "after": "— (Empty)"})
        elif new_desc and new_desc != str(target.get("description") or target.get("content") or ""):
            updates["description"] = new_desc
            updates["content"] = new_desc
            changes.append({"field": "Message", "before": str(target.get("description") or target.get("content") or ""), "after": new_desc})
        if new_cat in ("CIRCULAR", "HOLIDAY", "EVENT", "URGENT", "EXAM") and new_cat != str(target.get("category") or "").upper():
            # Only apply category if explicitly changed in user text or differing from default when text mentions category
            if any(k in raw_message.lower() for k in ("holiday", "exam", "urgent", "event", "circular")):
                updates["category"] = new_cat
                changes.append({"field": "Category", "before": str(target.get("category") or ""), "after": new_cat})
        if new_date and new_date != str(target.get("date") or "") and any(k in raw_message.lower() for k in ("date", "202", "tomorrow", "yesterday", "repu", "ninna")):
            updates["date"] = new_date
            changes.append({"field": "Date", "before": str(target.get("date") or ""), "after": new_date})

        if not updates:
            return _no_store_json({
                "type": "clarify",
                "reply": f"What would you like to change in notice '{target.get('title')}'? Provide the new title, message, date, or category.",
                "options": [f"Edit notice '{target.get('title')}': Updated message here"],
                "highlights": [],
                "columns": [],
                "rows": [],
                "suggested_followups": [f"Edit notice '{target.get('title')}': Updated details"],
            })

        return _no_store_json({
            "type": "action_preview",
            "reply": f"Ready to update notice '{target.get('title')}':",
            "action_id": f"act_{uuid.uuid4().hex[:10]}",
            "action_type": "edit_notice",
            "summary": f"Edit notice '{target.get('title')}'",
            "changes": changes,
            "payload": {"noticeId": target.get("id"), "title": target.get("title"), "updates": updates},
        })

    # 4. delete_notice (Principal Only — supports single or multiple matching notices)
    if action_type == "delete_notice":
        notices = load_notices()
        if not notices:
            return _no_store_json({
                "type": "answer",
                "reply": "There are no active notices to delete.",
                "highlights": [],
                "columns": [],
                "rows": [],
                "suggested_followups": ["Post a holiday notice"],
            })

        nid = str(params.get("notice_id") or "").strip()
        n_indices = params.get("notice_indices") if isinstance(params.get("notice_indices"), list) else []
        n_idx = params.get("notice_index")
        if not n_indices and n_idx is not None:
            n_indices = [n_idx]
        ntitle = str(params.get("notice_title") or "").strip().lower()

        matches = []
        if nid:
            matches = [n for n in notices if str(n.get("id") or "") == nid]
        elif n_indices:
            seen_ids = set()
            for raw_i in n_indices:
                try:
                    idx_int = int(raw_i)
                    if 1 <= idx_int <= len(notices):
                        cand = notices[idx_int - 1]
                        if cand.get("id") not in seen_ids:
                            seen_ids.add(cand.get("id"))
                            matches.append(cand)
                except (TypeError, ValueError):
                    continue
        elif ntitle:
            exact = [n for n in notices if str(n.get("title") or "").strip().lower() == ntitle]
            matches = exact if exact else [n for n in notices if ntitle in str(n.get("title") or "").lower()]

        if not matches:
            rows = [[str(i), str(n.get("date") or ""), str(n.get("category") or ""), str(n.get("title") or "")] for i, n in enumerate(notices, start=1)]
            return _no_store_json({
                "type": "clarify",
                "reply": "Which notice(s) would you like to delete? Pick by number or title below, or say 'Delete all notices':",
                "options": [f"Delete notice {i}" for i in range(1, min(len(notices), 3) + 1)] + ["Delete all notices"],
                "highlights": [{"label": "Active Notices", "value": str(len(notices))}],
                "columns": ["#", "Date", "Category", "Title"],
                "rows": rows,
                "suggested_followups": [f"Delete notice 1", "Delete all notices"],
            })

        affected_items = [f"[{n.get('date')}] {n.get('title')}" for n in matches]
        changes = [
            {
                "field": f"Notice #{idx}" if len(matches) > 1 else "Notice Title",
                "before": f"{n.get('title')} ({n.get('date')})",
                "after": "Permanently Deleted",
            }
            for idx, n in enumerate(matches[:15], start=1)
        ]
        if len(matches) > 15:
            changes.append({"field": "Additional Notices", "before": f"+{len(matches) - 15} more", "after": "Permanently Deleted"})

        return _no_store_json({
            "type": "action_preview",
            "reply": f"Confirm permanently deleting {len(matches)} notice(s) from the Website & ERP Notice Board:",
            "action_id": f"act_{uuid.uuid4().hex[:10]}",
            "action_type": "delete_notice",
            "isDestructive": True,
            "affectedItems": affected_items,
            "summary": (
                f"Delete notice '{matches[0].get('title')}' ({matches[0].get('date')})"
                if len(matches) == 1
                else f"Delete {len(matches)} matching notices"
            ),
            "changes": changes,
            "payload": {
                "noticeId": matches[0].get("id"),
                "noticeIds": [n.get("id") for n in matches],
                "titles": [n.get("title") for n in matches],
                "title": matches[0].get("title"),
            },
        })

    # 4b. delete_all_notices (Principal Only)
    if action_type == "delete_all_notices":
        notices = load_notices()
        if not notices:
            return _no_store_json({
                "type": "answer",
                "reply": "There are currently 0 active notices on the School Notice Board — nothing to delete.",
                "highlights": [{"label": "Active Notices", "value": "0"}],
                "columns": [],
                "rows": [],
                "suggested_followups": ["Post a holiday notice"],
            })

        affected_items = [f"{idx}. [{n.get('date')}] {n.get('title')}" for idx, n in enumerate(notices, start=1)]
        changes = [
            {"field": "Total Notices Affected", "before": f"{len(notices)} active notice(s)", "after": "0 notices (All Deleted)"},
        ]
        for idx, n in enumerate(notices[:12], start=1):
            changes.append({
                "field": f"Notice #{idx}",
                "before": f"{n.get('title')} ({n.get('date')})",
                "after": "Removed",
            })
        if len(notices) > 12:
            changes.append({"field": "Remaining", "before": f"+{len(notices) - 12} more notice(s)", "after": "Removed"})

        return _no_store_json({
            "type": "action_preview",
            "reply": f"Warning: This will permanently delete ALL {len(notices)} active notice(s) from the Website & ERP Notice Board.",
            "action_id": f"act_{uuid.uuid4().hex[:10]}",
            "action_type": "delete_all_notices",
            "isDestructive": True,
            "affectedItems": affected_items,
            "summary": f"Delete ALL {len(notices)} active notices",
            "changes": changes,
            "payload": {"noticeIds": [n.get("id") for n in notices], "count": len(notices)},
        })

    # 4c. delete_notices alias -> routes cleanly to delete_all_notices or delete_notice
    if action_type == "delete_notices":
        notices = load_notices()
        if not params.get("notice_title") and not params.get("notice_id") and not params.get("notice_index") and not params.get("notice_indices"):
            params = {**params}
            action_type = "delete_all_notices"
        else:
            action_type = "delete_notice"

    # 5. update_vacancies (Principal Only — single class OR multiple/all classes)
    if action_type == "update_vacancies":
        if any(f.lower() in ("seats", "seat", "iit_total", "vacancies") for f in req_clear_fields) or clear_req:
            return _ai_unable_to_clear_response(
                "Seat Count",
                "Please provide a valid non-negative number (for example, set seats to 0 for House Full).",
            )
        is_iit = bool(params.get("is_iit"))
        raw_class_list = params.get("class_names") if isinstance(params.get("class_names"), list) else []
        target_classes = [_normalize_erp_grade(c) for c in raw_class_list if _normalize_erp_grade(c) in VALID_CLASSES]
        if bool(params.get("apply_all_classes")) and not target_classes:
            target_classes = ["Class 6", "Class 7", "Class 8", "Class 9"] if is_iit else list(VALID_CLASSES)

        if len(target_classes) > 1:
            if is_iit:
                target_classes = [c for c in target_classes if c in ("Class 6", "Class 7", "Class 8", "Class 9")]
                raw_total = params.get("iit_total") if params.get("iit_total") is not None else params.get("seats")
                try:
                    new_total = int(raw_total)
                    if new_total < 0:
                        raise ValueError
                except (TypeError, ValueError):
                    return _no_store_json({"type": "answer", "reply": "Please specify a valid non-negative IIT seat capacity.", "highlights": [], "columns": [], "rows": [], "suggested_followups": []})
                return _no_store_json({
                    "type": "action_preview",
                    "reply": f"Ready to update IIT Foundation seat capacity across {len(target_classes)} classes:",
                    "action_id": f"act_{uuid.uuid4().hex[:10]}",
                    "action_type": "update_vacancies",
                    "isDestructive": len(target_classes) > 10,
                    "scopeBadge": f"BULK • {len(target_classes)} classes",
                    "affectedItems": [f"{c} IIT Capacity → {new_total}" for c in target_classes],
                    "summary": f"Set IIT capacity to {new_total} across {len(target_classes)} classes",
                    "changes": [{"field": f"{len(target_classes)} IIT Classes", "before": "Current capacities", "after": f"{new_total} seats each"}],
                    "payload": {"track": "IIT", "bulkClasses": target_classes, "total": new_total},
                })
            raw_seats = params.get("seats")
            try:
                seats_count = int(raw_seats)
                if seats_count < 0:
                    raise ValueError
            except (TypeError, ValueError):
                return _no_store_json({"type": "answer", "reply": "Please specify a valid non-negative seat count.", "highlights": [], "columns": [], "rows": [], "suggested_followups": []})
            req_status = str(params.get("seat_status") or "").strip()
            if req_status not in ("Admissions Open", "Seats Filling Fast", "House Full"):
                req_status = "House Full" if seats_count == 0 else ("Seats Filling Fast" if seats_count <= 5 else "Admissions Open")
            return _no_store_json({
                "type": "action_preview",
                "reply": f"Ready to update available seats to {seats_count} ({req_status}) across {len(target_classes)} classes:",
                "action_id": f"act_{uuid.uuid4().hex[:10]}",
                "action_type": "update_vacancies",
                "isDestructive": len(target_classes) > 10 or seats_count == 0,
                "scopeBadge": f"BULK • {len(target_classes)} classes",
                "affectedItems": [f"{c}: {seats_count} seats ({req_status})" for c in target_classes],
                "summary": f"Set vacancies to {seats_count} ({req_status}) for {len(target_classes)} classes",
                "changes": [{"field": "Target Classes", "before": ", ".join(target_classes[:5]) + (f" +{len(target_classes)-5} more" if len(target_classes) > 5 else ""), "after": f"{seats_count} seats ({req_status})"}],
                "payload": {"track": "General", "bulkClasses": target_classes, "seats": seats_count, "status": req_status},
            })

        cls = target_classes[0] if len(target_classes) == 1 else _normalize_erp_grade(params.get("grade"))
        is_iit = bool(params.get("is_iit"))
        if not cls or cls not in VALID_CLASSES:
            return _no_store_json({
                "type": "answer",
                "reply": "Please specify a valid class (e.g., LKG, UKG, Class 1–Class 10) and the new seat count.",
                "highlights": [],
                "columns": [],
                "rows": [],
                "suggested_followups": ["Seat availability", "Update Class 5 seats to 15"],
            })

        if is_iit:
            if cls not in ("Class 6", "Class 7", "Class 8", "Class 9"):
                return _no_store_json({"type": "answer", "reply": "IIT Foundation seats only apply to Class 6 through Class 9.", "highlights": [], "columns": [], "rows": [], "suggested_followups": []})
            raw_total = params.get("iit_total") if params.get("iit_total") is not None else params.get("seats")
            try:
                new_total = int(raw_total)
                if new_total < 0:
                    raise ValueError
            except (TypeError, ValueError):
                return _no_store_json({"type": "answer", "reply": f"Please specify a valid non-negative seat capacity for {cls} IIT.", "highlights": [], "columns": [], "rows": [], "suggested_followups": []})
            settings = load_settings()
            cur = (settings.get("iit_seats") or {}).get(cls, {"total": 10, "allocated": 0})
            return _no_store_json({
                "type": "action_preview",
                "reply": f"Ready to update {cls} IIT Foundation seat capacity:",
                "action_id": f"act_{uuid.uuid4().hex[:10]}",
                "action_type": "update_vacancies",
                "summary": f"Update {cls} IIT Foundation capacity from {cur.get('total', 10)} to {new_total}",
                "changes": [
                    {"field": f"{cls} IIT Capacity", "before": f"{cur.get('total', 10)} total ({cur.get('allocated', 0)} allocated)", "after": f"{new_total} total"},
                ],
                "payload": {"track": "IIT", "className": cls, "total": new_total, "allocated": int(cur.get("allocated", 0))},
            })

        raw_seats = params.get("seats")
        try:
            seats_count = int(raw_seats)
            if seats_count < 0:
                raise ValueError
        except (TypeError, ValueError):
            return _no_store_json({"type": "answer", "reply": f"Please specify a valid non-negative number of seats for {cls}.", "highlights": [], "columns": [], "rows": [], "suggested_followups": []})

        seats_map = load_seats()
        cur_cfg = seats_map.get(cls, {"availableSeats": 0, "status": "House Full"})
        req_status = str(params.get("seat_status") or "").strip()
        if req_status not in ("Admissions Open", "Seats Filling Fast", "House Full"):
            req_status = "House Full" if seats_count == 0 else ("Seats Filling Fast" if seats_count <= 5 else "Admissions Open")

        return _no_store_json({
            "type": "action_preview",
            "reply": f"Ready to update live website seat count for {cls}:",
            "action_id": f"act_{uuid.uuid4().hex[:10]}",
            "action_type": "update_vacancies",
            "summary": f"Set {cls} vacancies to {seats_count} ({req_status})",
            "changes": [
                {"field": f"{cls} Available Seats", "before": str(cur_cfg.get("availableSeats", 0)), "after": str(seats_count)},
                {"field": f"{cls} Seat Status", "before": str(cur_cfg.get("status", "House Full")), "after": req_status},
            ],
            "payload": {"track": "General", "className": cls, "seats": seats_count, "status": req_status},
        })

    # 6. toggle_admissions (Principal Only)
    if action_type == "toggle_admissions":
        settings = load_settings()
        cur_open = bool(settings.get("admissions_open", True))
        target_open = params.get("admissions_open")
        if target_open is None:
            target_open = not cur_open
        else:
            target_open = bool(target_open)
        closed_msg = str(params.get("admissions_closed_message") or "").strip() or settings.get("admissions_closed_message") or DEFAULT_ADMISSIONS_CLOSED_MESSAGE

        return _no_store_json({
            "type": "action_preview",
            "reply": f"Ready to {'OPEN' if target_open else 'CLOSE'} the public Online Admissions Portal:",
            "action_id": f"act_{uuid.uuid4().hex[:10]}",
            "action_type": "toggle_admissions",
            "summary": f"{'Open' if target_open else 'Close'} school admissions portal",
            "changes": [
                {"field": "Online Admissions", "before": "OPEN" if cur_open else "CLOSED", "after": "OPEN" if target_open else "CLOSED"},
                *([] if target_open else [{"field": "Closed Banner Message", "before": str(settings.get("admissions_closed_message") or ""), "after": closed_msg}]),
            ],
            "payload": {"admissions_open": target_open, "admissions_closed_message": closed_msg},
        })

    # 6b. manage_admissions (Principal Only — approve/reject/delete/enroll single or bulk applications)
    if action_type == "manage_admissions":
        adm_action = str(params.get("admission_action") or "").strip().lower()
        apps = load_admissions()
        if not adm_action:
            return _no_store_json({
                "type": "clarify",
                "reply": "What admission action would you like to take — approve, reject (re-upload), delete, or enroll approved applications?",
                "options": ["Approve all pending admissions", "Enroll approved admissions into ERP students"],
                "highlights": [], "columns": [], "rows": [],
                "suggested_followups": ["List admission applications", "Approve all pending admissions"],
            })

        adm_id = str(params.get("admission_id") or "").strip()
        adm_filter = str(params.get("admission_filter") or "").strip().lower()
        grade_f = _normalize_erp_grade(params.get("grade")) if params.get("grade") else ""

        if adm_action == "enroll":
            approved_apps = [a for a in apps if a.get("status") == "Approved" and (not grade_f or _normalize_erp_grade(a.get("grade")) == grade_f)]
            existing_adms = {_stu_adm(s) for s in _load_erp_collection("erp_students", ERP_STUDENTS_TMP_FILE)}
            eligible = [
                a for a in approved_apps
                if str(a.get("referenceCode") or a.get("id") or "").strip().upper() not in existing_adms
                and _normalize_erp_grade(a.get("grade"))
                and _normalize_dob(a.get("birthDate"))
            ]
            if not eligible:
                return _no_store_json({"type": "answer", "reply": "There are no new Approved admissions ready to enroll into ERP students.", "highlights": [], "columns": [], "rows": [], "suggested_followups": ["List admission applications"]})
            return _no_store_json({
                "type": "action_preview",
                "reply": f"Ready to enroll {len(eligible)} Approved admission application(s) into Active ERP Students:",
                "action_id": f"act_{uuid.uuid4().hex[:10]}",
                "action_type": "manage_admissions",
                "isDestructive": len(eligible) > 10,
                "scopeBadge": f"{'BULK' if len(eligible) > 1 else 'SINGLE'} • {len(eligible)} application(s)",
                "affectedItems": [f"{a.get('referenceCode') or a.get('id')} • {a.get('studentName')} ({a.get('grade')})" for a in eligible],
                "summary": f"Enroll {len(eligible)} approved admission(s) into ERP Students",
                "changes": [{"field": "Approved Applications", "before": f"{len(eligible)} pending ERP sync", "after": "Created as Active ERP Students"}],
                "payload": {"admissionAction": "enroll", "admissionIds": [str(a.get("id") or "") for a in eligible]},
            })

        matched_apps = []
        if adm_id:
            matched_apps = [a for a in apps if adm_id.lower() in (str(a.get("id") or "").lower(), str(a.get("referenceCode") or "").lower())]
        elif adm_filter == "pending":
            matched_apps = [a for a in apps if a.get("status") == "Pending Review" and (not grade_f or _normalize_erp_grade(a.get("grade")) == grade_f)]
        elif adm_filter == "approved":
            matched_apps = [a for a in apps if a.get("status") == "Approved" and (not grade_f or _normalize_erp_grade(a.get("grade")) == grade_f)]
        elif adm_filter == "all":
            matched_apps = [a for a in apps if not grade_f or _normalize_erp_grade(a.get("grade")) == grade_f]

        if not matched_apps:
            rows = [[str(a.get("referenceCode") or a.get("id") or ""), str(a.get("studentName") or ""), str(a.get("grade") or ""), str(a.get("status") or "Pending Review")] for a in apps[:15]]
            return _no_store_json({
                "type": "clarify",
                "reply": "Which admission application(s) should I update? Pick an Admission ID below or say 'Approve all pending admissions':",
                "options": ["Approve all pending admissions", "Enroll approved admissions"] if apps else [],
                "highlights": [{"label": "Total Applications", "value": str(len(apps))}],
                "columns": ["Ref ID", "Student Name", "Class", "Status"] if rows else [],
                "rows": rows,
                "suggested_followups": ["List admission applications"],
            })

        next_st = "Deleted" if adm_action == "delete" else ("Approved" if adm_action == "approve" else "Re-upload Requested")
        return _no_store_json({
            "type": "action_preview",
            "reply": f"Confirm setting {len(matched_apps)} admission application(s) to '{next_st}':",
            "action_id": f"act_{uuid.uuid4().hex[:10]}",
            "action_type": "manage_admissions",
            "isDestructive": adm_action == "delete" or len(matched_apps) > 10,
            "scopeBadge": f"{'BULK' if len(matched_apps) > 1 else 'SINGLE'} • {len(matched_apps)} application(s)",
            "affectedItems": [f"{a.get('referenceCode') or a.get('id')} • {a.get('studentName')} ({a.get('grade')} - {a.get('status')})" for a in matched_apps],
            "summary": f"{adm_action.title()} {len(matched_apps)} admission application(s)",
            "changes": [{"field": "Applications Affected", "before": f"{len(matched_apps)} application(s)", "after": next_st}],
            "payload": {"admissionAction": adm_action, "newStatus": next_st, "admissionIds": [str(a.get("id") or "") for a in matched_apps]},
        })

    # 6c. manage_website_settings (Principal Only — settings, gallery memories, contact messages)
    if action_type == "manage_website_settings":
        mem_act = str(params.get("memory_action") or "").strip().lower()
        msg_act = str(params.get("message_action") or "").strip().lower()
        set_key = str(params.get("website_setting_key") or "").strip()

        if mem_act:
            memories = load_gallery_memories()
            mem_id = str(params.get("memory_id") or "").strip()
            if mem_id == "ALL_PENDING":
                targets = [m for m in memories if str(m.get("status") or "pending").lower() == "pending"]
            elif mem_id == "ALL":
                targets = list(memories)
            elif mem_id:
                targets = [m for m in memories if str(m.get("id") or "") == mem_id]
            else:
                targets = [m for m in memories if str(m.get("status") or "pending").lower() == "pending"] if mem_act == "approved" else []
            if not targets:
                return _no_store_json({"type": "answer", "reply": "No matching gallery memories found.", "highlights": [], "columns": [], "rows": [], "suggested_followups": ["List gallery memories"]})
            return _no_store_json({
                "type": "action_preview",
                "reply": f"Confirm updating {len(targets)} gallery memory submission(s) to '{mem_act}':",
                "action_id": f"act_{uuid.uuid4().hex[:10]}",
                "action_type": "manage_website_settings",
                "isDestructive": mem_act == "delete" or len(targets) > 10,
                "scopeBadge": f"{'BULK' if len(targets) > 1 else 'SINGLE'} • {len(targets)} memor{'ies' if len(targets) != 1 else 'y'}",
                "affectedItems": [f"{m.get('id')} • {m.get('name')} ({m.get('status')})" for m in targets],
                "summary": f"{'Delete' if mem_act == 'delete' else f'Set to {mem_act}'} {len(targets)} gallery memories",
                "changes": [{"field": "Gallery Memories", "before": f"{len(targets)} item(s)", "after": mem_act.upper()}],
                "payload": {"subType": "memories", "memoryAction": mem_act, "memoryIds": [str(m.get("id") or "") for m in targets]},
            })

        if msg_act == "delete":
            msgs = load_contact_messages()
            mid = str(params.get("message_id") or "").strip()
            targets = list(msgs) if mid == "ALL" else [m for m in msgs if str(m.get("id") or "") == mid]
            if not targets:
                return _no_store_json({"type": "answer", "reply": "No matching website contact messages found.", "highlights": [], "columns": [], "rows": [], "suggested_followups": ["List website messages"]})
            return _no_store_json({
                "type": "action_preview",
                "reply": f"Warning: Confirm deleting {len(targets)} website contact message(s):",
                "action_id": f"act_{uuid.uuid4().hex[:10]}",
                "action_type": "manage_website_settings",
                "isDestructive": True,
                "scopeBadge": f"{'BULK' if len(targets) > 1 else 'SINGLE'} • {len(targets)} message(s)",
                "affectedItems": [f"{m.get('id')} • {m.get('name')}: {m.get('subject')}" for m in targets],
                "summary": f"Delete {len(targets)} website contact message(s)",
                "changes": [{"field": "Website Inbox", "before": f"{len(targets)} message(s)", "after": "Permanently Deleted"}],
                "payload": {"subType": "messages", "messageIds": [str(m.get("id") or "") for m in targets]},
            })

        if not set_key:
            return _no_store_json({"type": "clarify", "reply": "Which website setting, gallery memory, or inbox message would you like to update?", "options": ["Approve all pending memories", "List website messages"], "highlights": [], "columns": [], "rows": [], "suggested_followups": ["List gallery memories", "List website messages"]})

        settings = load_settings()
        val = params.get("website_setting_value")
        before_val = str(_resolve_school_phone() if set_key == "schoolPhone" else settings.get(set_key, ""))
        return _no_store_json({
            "type": "action_preview",
            "reply": f"Ready to update website setting '{set_key}':",
            "action_id": f"act_{uuid.uuid4().hex[:10]}",
            "action_type": "manage_website_settings",
            "summary": f"Update {set_key}",
            "changes": [{"field": set_key, "before": before_val or "—", "after": str(val)}],
            "payload": {"subType": "settings", "key": set_key, "value": val},
        })

    # 7. record_fee_payment (Principal Only — single OR bulk across any target scope)
    if action_type == "record_fee_payment":
        all_students = _sort_erp_students([_ai_normalize_student_dict(s) for s in _load_erp_collection("erp_students", ERP_STUDENTS_TMP_FILE)])
        active_students = [s for s in all_students if s.get("status", "Active") == "Active"]
        fee_docs = _load_erp_collection("erp_fees", ERP_FEES_TMP_FILE)
        fee_by_adm = {_normalize_admission_no_token(d.get("admissionNo") or d.get("id")): d for d in fee_docs}

        scope = _ai_resolve_target_scope(params, raw_message, user, active_students, history=history, fee_by_adm=fee_by_adm)
        if scope["status"] in ("disambiguate", "not_found", "empty", "forbidden"):
            return scope["response"]
        if scope["status"] != "ok":
            return _no_store_json({
                "type": "clarify",
                "reply": "Which student, section, or class should I record the fee payment for? (e.g., 'Record ₹5,000 Tuition Fee for VBHS-2601' or 'Mark all 10th D students paid 5,000 Term 1').",
                "options": ["Class-wise pending fees"],
                "highlights": [], "columns": [], "rows": [], "suggested_followups": ["Class-wise pending fees"],
            })

        try:
            amount = round(float(params.get("amount") or 0), 2)
            if amount <= 0:
                raise ValueError
        except (TypeError, ValueError):
            return _no_store_json({
                "type": "answer",
                "reply": f"Please specify a valid payment amount (> ₹0) for {scope['scope_label']}.",
                "highlights": [], "columns": [], "rows": [], "suggested_followups": [],
            })

        target_students = scope["students"]
        fee_head = str(params.get("fee_head") or "Tuition Fee").strip() or "Tuition Fee"
        if fee_head == "IIT Fee":
            non_iit = [s for s in target_students if not is_iit_eligible(s.get("grade"), s.get("section"))]
            if non_iit:
                return _no_store_json({
                    "type": "answer",
                    "reply": f"I'm unable to do that because IIT Fee is only applicable for Class 6 to Class 9 Section D ({len(non_iit)} selected student(s) are outside IIT sections).",
                    "highlights": [], "columns": [], "rows": [], "suggested_followups": [],
                })

        payment_mode = str(params.get("payment_mode") or "Cash").strip() or "Cash"
        pay_date = _normalize_attendance_date(params.get("date")) or today_ist
        remarks = str(params.get("remarks") or "").strip()

        affected_items = []
        total_before_paid = 0.0
        total_before_due = 0.0
        for stu in target_students:
            adm_no = _stu_adm(stu)
            ledger = _build_student_fee_view(stu, fee_by_adm.get(_normalize_admission_no_token(adm_no)))
            total_before_paid += ledger["paidAmount"]
            total_before_due += ledger["balanceDue"]
            new_paid_s = round(ledger["paidAmount"] + amount, 2)
            affected_items.append(f"{stu.get('studentName')} ({adm_no}): +{_ai_format_inr(amount)} (Paid {_ai_format_inr(ledger['paidAmount'])} → {_ai_format_inr(new_paid_s)})")

        grand_added = round(amount * len(target_students), 2)
        is_bulk = len(target_students) > 1
        changes = (
            [
                {"field": "Student", "before": f"{target_students[0].get('grade')} - Sec {target_students[0].get('section')}", "after": f"{target_students[0].get('studentName')} ({_stu_adm(target_students[0])})"},
                {"field": "Payment", "before": "—", "after": f"{_ai_format_inr(amount)} via {payment_mode} ({fee_head}) on {pay_date}"},
                {"field": "Total Paid", "before": _ai_format_inr(total_before_paid), "after": _ai_format_inr(total_before_paid + amount)},
                {"field": "Balance Due", "before": _ai_format_inr(total_before_due), "after": _ai_format_inr(max(0.0, total_before_due - amount))},
            ]
            if not is_bulk
            else [
                {"field": "Target Scope", "before": scope["scope_label"], "after": f"{len(target_students)} student(s)"},
                {"field": "Payment Per Student", "before": "—", "after": f"{_ai_format_inr(amount)} ({fee_head} via {payment_mode}) on {pay_date}"},
                {"field": "Total Collection", "before": _ai_format_inr(total_before_paid), "after": f"{_ai_format_inr(total_before_paid + grand_added)} (+{_ai_format_inr(grand_added)})"},
            ]
        )

        adm_list = [_stu_adm(s) for s in target_students]
        return _no_store_json({
            "type": "action_preview",
            "reply": (
                f"Ready to record {_ai_format_inr(amount)} fee payment for {scope['scope_label']}:"
                if not is_bulk
                else f"Ready to record {_ai_format_inr(amount)} payment for {len(target_students)} students ({_ai_format_inr(grand_added)} total):"
            ),
            "action_id": f"act_{uuid.uuid4().hex[:10]}",
            "action_type": "record_fee_payment",
            "isDestructive": len(target_students) > 10,
            "scopeBadge": scope["scope_badge"],
            "affectedItems": affected_items if is_bulk else [],
            "summary": f"Record {_ai_format_inr(amount)} ({fee_head}, {payment_mode}) for {scope['scope_label']}",
            "changes": changes,
            "payload": {
                "admissionNo": adm_list[0],
                "admissionNos": adm_list,
                "amount": amount,
                "feeHead": fee_head,
                "paymentMode": payment_mode,
                "date": pay_date,
                "remarks": remarks,
            },
        })

    # 7b. Fee structure (single & bulk), edit receipt, delete receipt
    if action_type in ("update_fee", "fee_structure", "set_fee_structure", "edit_fee_receipt", "delete_fee_receipt"):
        all_students = _sort_erp_students([_ai_normalize_student_dict(s) for s in _load_erp_collection("erp_students", ERP_STUDENTS_TMP_FILE)])
        active_students = [s for s in all_students if s.get("status", "Active") == "Active"]
        fee_docs = _load_erp_collection("erp_fees", ERP_FEES_TMP_FILE)
        fee_by_adm = {_normalize_admission_no_token(d.get("admissionNo") or d.get("id")): d for d in fee_docs}

        receipt_no = str(params.get("receipt_no") or "").strip().upper()
        delete_receipt = bool(params.get("delete_receipt")) or action_type == "delete_fee_receipt"
        is_receipt_op = delete_receipt or action_type == "edit_fee_receipt" or bool(receipt_no)
        fee_clear_fields = [f.lower() for f in req_clear_fields]

        compulsory_receipt_map = {
            "amount": "Receipt Amount",
            "date": "Payment Date",
            "feehead": "Fee Head",
            "fee_head": "Fee Head",
            "paymentmode": "Payment Mode",
            "payment_mode": "Payment Mode",
        }
        if is_receipt_op:
            for fcf in fee_clear_fields:
                if fcf in compulsory_receipt_map:
                    return _ai_unable_to_clear_response(
                        compulsory_receipt_map[fcf],
                        "You can enter a new value or delete the receipt instead.",
                    )

        scope = _ai_resolve_target_scope(params, raw_message, user, active_students, history=history, fee_by_adm=fee_by_adm)
        if scope["status"] in ("disambiguate", "not_found", "empty", "forbidden"):
            return scope["response"]
        if scope["status"] != "ok":
            return _no_store_json({
                "type": "clarify",
                "reply": (
                    "Which student, section, class, or whole school should I update the fees for? "
                    "(For example: 'All students of Class 10', 'Class 10 A', or 'Whole school')"
                ),
                "options": ["All students of Class 10", "Whole school", "Class 10 - Section A"],
                "highlights": [], "columns": [], "rows": [],
                "suggested_followups": ["All students of Class 10", "Whole school"],
            })

        target_students = scope["students"]

        # Branch A: Receipt Edit / Delete (single OR bulk by scope + optional date)
        if is_receipt_op:
            if len(target_students) > 1 or (delete_receipt and not receipt_no):
                explicit_date = _normalize_attendance_date(params.get("date")) if re.search(r"\b(\d{4}-\d{2}-\d{2}|yesterday|today|ninna|eroju|\d{1,2}\s+[a-z]{3,})\b", raw_message.lower()) else ""
                receipt_items = []
                affected_items = []
                total_voided = 0.0
                for stu in target_students:
                    adm_no = _stu_adm(stu)
                    ledger = _build_student_fee_view(stu, fee_by_adm.get(_normalize_admission_no_token(adm_no)))
                    for p in ledger.get("payments") or []:
                        if receipt_no and str(p.get("receiptNo") or "").strip().upper() != receipt_no:
                            continue
                        if explicit_date and str(p.get("date") or "") != explicit_date:
                            continue
                        rcp_id = str(p.get("receiptNo") or "").strip().upper()
                        amt = float(p.get("amount") or 0)
                        receipt_items.append({"admissionNo": adm_no, "receiptNo": rcp_id})
                        affected_items.append(f"{stu.get('studentName')} ({adm_no}) • {rcp_id} ({_ai_format_inr(amt)} on {p.get('date')})")
                        total_voided += amt
                if not receipt_items:
                    return _no_store_json({"type": "answer", "reply": f"No matching fee receipts were found for {scope['scope_label']}.", "highlights": [], "columns": [], "rows": [], "suggested_followups": ["Class-wise pending fees"]})
                return _no_store_json({
                    "type": "action_preview",
                    "reply": f"Warning: Confirm deleting {len(receipt_items)} fee receipt(s) totaling {_ai_format_inr(total_voided)}:",
                    "action_id": f"act_{uuid.uuid4().hex[:10]}",
                    "action_type": "delete_fee_receipt",
                    "isDestructive": True,
                    "scopeBadge": f"{'BULK' if len(receipt_items) > 1 else 'SINGLE'} • {len(receipt_items)} receipt(s)",
                    "affectedItems": affected_items,
                    "summary": f"Delete {len(receipt_items)} fee receipt(s) ({_ai_format_inr(total_voided)})",
                    "changes": [
                        {"field": "Receipts Deleted", "before": f"{len(receipt_items)} receipt(s)", "after": "Permanently Voided"},
                        {"field": "Total Amount Reversed", "before": _ai_format_inr(total_voided), "after": "Added back to Balance Due"},
                    ],
                    "payload": {"mode": "bulk_delete_receipts", "items": receipt_items},
                })

            stu = target_students[0]
            adm_no = _stu_adm(stu)
            ledger = _build_student_fee_view(stu, fee_by_adm.get(_normalize_admission_no_token(adm_no)))
            payments = list(ledger.get("payments") or [])
            if not payments:
                return _no_store_json({"type": "answer", "reply": f"{ledger['studentName']} ({adm_no}) has no recorded fee receipts to edit or delete.", "highlights": [], "columns": [], "rows": [], "suggested_followups": [f"Record fee payment for {adm_no}"]})
            target_rcp = next((p for p in payments if str(p.get("receiptNo") or "").strip().upper() == receipt_no), None) if receipt_no else (payments[0] if len(payments) == 1 else None)
            if not target_rcp:
                rows = [[p.get("receiptNo", ""), p.get("date", ""), p.get("feeHead", ""), p.get("paymentMode", ""), _ai_format_inr(p.get("amount", 0))] for p in payments]
                return _no_store_json({
                    "type": "clarify",
                    "reply": f"Please specify which receipt number for {ledger['studentName']} ({adm_no}) you want to {'delete' if delete_receipt else 'edit'}:",
                    "options": [f"{'Delete' if delete_receipt else 'Edit'} receipt {p.get('receiptNo')} for {adm_no}" for p in payments[:3]],
                    "highlights": [{"label": "Receipts", "value": str(len(payments))}],
                    "columns": ["Receipt No", "Date", "Fee Head", "Mode", "Amount"],
                    "rows": rows,
                    "suggested_followups": [f"{'Delete' if delete_receipt else 'Edit'} receipt {payments[0].get('receiptNo')} for {adm_no}"],
                })
            rcp_id = str(target_rcp.get("receiptNo") or "").strip().upper()
            if "remarks" in fee_clear_fields:
                old_rem = str(target_rcp.get("remarks") or "").strip()
                if not old_rem:
                    return _no_store_json({"type": "answer", "reply": f"Remarks on receipt {rcp_id} are already empty (—).", "highlights": [], "columns": [], "rows": [], "suggested_followups": [f"Fees for {adm_no}"]})
                return _no_store_json({
                    "type": "action_preview",
                    "reply": f"Ready to clear remarks on receipt {rcp_id} for {ledger['studentName']} ({adm_no}):",
                    "action_id": f"act_{uuid.uuid4().hex[:10]}",
                    "action_type": "edit_fee_receipt",
                    "scopeBadge": "SINGLE • 1 receipt",
                    "summary": f"Clear remarks on receipt {rcp_id}",
                    "changes": [{"field": f"Receipt {rcp_id} Remarks", "before": old_rem, "after": "— (Empty)"}],
                    "payload": {
                        "mode": "edit_receipt", "admissionNo": adm_no, "receiptNo": rcp_id,
                        "amount": round(float(target_rcp.get("amount") or 0), 2),
                        "feeHead": str(target_rcp.get("feeHead") or "Tuition Fee"),
                        "paymentMode": str(target_rcp.get("paymentMode") or "Cash"),
                        "date": target_rcp.get("date") or today_ist, "remarks": "",
                    },
                })
            if delete_receipt:
                new_paid = round(max(0.0, ledger["paidAmount"] - float(target_rcp.get("amount") or 0)), 2)
                new_due = round(max(0.0, ledger["netFee"] - new_paid), 2)
                return _no_store_json({
                    "type": "action_preview",
                    "reply": f"Warning: Confirm deleting receipt {rcp_id} for {ledger['studentName']} ({adm_no}):",
                    "action_id": f"act_{uuid.uuid4().hex[:10]}",
                    "action_type": "delete_fee_receipt",
                    "isDestructive": True,
                    "scopeBadge": "SINGLE • 1 receipt",
                    "affectedItems": [f"Receipt {rcp_id}: {_ai_format_inr(target_rcp.get('amount', 0))} ({target_rcp.get('date')})"],
                    "summary": f"Delete fee receipt {rcp_id} ({_ai_format_inr(target_rcp.get('amount', 0))}) for {ledger['studentName']}",
                    "changes": [
                        {"field": "Receipt", "before": f"{rcp_id} • {_ai_format_inr(target_rcp.get('amount', 0))}", "after": "Permanently Deleted"},
                        {"field": "Total Paid", "before": _ai_format_inr(ledger["paidAmount"]), "after": _ai_format_inr(new_paid)},
                        {"field": "Balance Due", "before": _ai_format_inr(ledger["balanceDue"]), "after": _ai_format_inr(new_due)},
                    ],
                    "payload": {"mode": "delete_receipt", "admissionNo": adm_no, "receiptNo": rcp_id, "deleteReceipt": True},
                })
            new_amt = params.get("amount")
            if new_amt is None or float(new_amt or 0) <= 0:
                return _no_store_json({"type": "clarify", "reply": f"What should the new amount be for receipt {rcp_id} (currently {_ai_format_inr(target_rcp.get('amount', 0))})?", "options": [], "highlights": [], "columns": [], "rows": [], "suggested_followups": [f"Edit receipt {rcp_id} for {adm_no} to 5000"]})
            new_amt = round(float(new_amt), 2)
            diff = new_amt - float(target_rcp.get("amount") or 0)
            new_paid = round(max(0.0, ledger["paidAmount"] + diff), 2)
            new_due = round(max(0.0, ledger["netFee"] - new_paid), 2)
            return _no_store_json({
                "type": "action_preview",
                "reply": f"Ready to update receipt {rcp_id} for {ledger['studentName']} ({adm_no}):",
                "action_id": f"act_{uuid.uuid4().hex[:10]}",
                "action_type": "edit_fee_receipt",
                "scopeBadge": "SINGLE • 1 receipt",
                "summary": f"Update receipt {rcp_id} from {_ai_format_inr(target_rcp.get('amount', 0))} to {_ai_format_inr(new_amt)}",
                "changes": [
                    {"field": f"Receipt {rcp_id} Amount", "before": _ai_format_inr(target_rcp.get("amount", 0)), "after": _ai_format_inr(new_amt)},
                    {"field": "Total Paid", "before": _ai_format_inr(ledger["paidAmount"]), "after": _ai_format_inr(new_paid)},
                    {"field": "Balance Due", "before": _ai_format_inr(ledger["balanceDue"]), "after": _ai_format_inr(new_due)},
                ],
                "payload": {
                    "mode": "edit_receipt", "admissionNo": adm_no, "receiptNo": rcp_id, "amount": new_amt,
                    "feeHead": str(params.get("fee_head") or target_rcp.get("feeHead") or "Tuition Fee"),
                    "paymentMode": str(params.get("payment_mode") or target_rcp.get("paymentMode") or "Cash"),
                    "date": _normalize_attendance_date(params.get("date")) or target_rcp.get("date") or today_ist,
                    "remarks": str(params.get("remarks") or target_rcp.get("remarks") or ""),
                },
            })

        # Branch B: Fee Structure (Set / Add / Reduce / Clear expected totalFee, iitFee, or concession across ANY scope)
        fee_mode = str(params.get("fee_mode") or "set").strip().lower()
        if fee_mode not in ("set", "add", "reduce", "clear"):
            fee_mode = "set"

        target_field = "totalFee"
        raw_val = params.get("total_fee")
        if "concession" in fee_clear_fields or params.get("concession") is not None:
            target_field = "concession"
            raw_val = 0.0 if ("concession" in fee_clear_fields or fee_mode == "clear") else params.get("concession")
        elif params.get("iit_fee") is not None:
            target_field = "iitFee"
            raw_val = 0.0 if fee_mode == "clear" else params.get("iit_fee")
        elif "totalfee" in fee_clear_fields or fee_mode == "clear":
            target_field = "totalFee"
            raw_val = 0.0
        elif raw_val is None:
            raw_val = params.get("amount")

        if raw_val is None and fee_mode != "clear":
            return _no_store_json({
                "type": "clarify",
                "reply": f"What fee amount would you like to apply for {scope['scope_label']}?",
                "options": [f"Set total fee to 40,000 for {scope['scope_label']}"],
                "highlights": [], "columns": [], "rows": [],
                "suggested_followups": ["Class-wise pending fees"],
            })

        val_amt = round(max(0.0, float(raw_val or 0.0)), 2)
        items_payload = []
        affected_items = []
        sum_before_field = 0.0
        sum_after_field = 0.0
        sum_before_due = 0.0
        sum_after_due = 0.0

        for stu in target_students:
            adm_no = _stu_adm(stu)
            ledger = _build_student_fee_view(stu, fee_by_adm.get(_normalize_admission_no_token(adm_no)))
            cur_total = ledger["totalFee"]
            cur_iit = ledger["iitFee"]
            cur_conc = ledger["concession"]
            stu_iit_ok = ledger["isIit"]

            if target_field == "iitFee" and not stu_iit_ok:
                continue

            cur_val = cur_total if target_field == "totalFee" else (cur_conc if target_field == "concession" else cur_iit)
            if fee_mode == "clear":
                new_val = 0.0
            elif fee_mode == "add":
                new_val = round(cur_val + val_amt, 2)
            elif fee_mode == "reduce":
                new_val = round(max(0.0, cur_val - val_amt), 2)
            else:
                new_val = val_amt

            new_total = new_val if target_field == "totalFee" else cur_total
            new_conc = new_val if target_field == "concession" else cur_conc
            new_iit = (new_val if target_field == "iitFee" else cur_iit) if stu_iit_ok else 0.0
            new_net = round(max(0.0, new_total + new_iit - new_conc), 2)
            new_due = round(max(0.0, new_net - ledger["paidAmount"]), 2)

            sum_before_field += cur_val
            sum_after_field += new_val
            sum_before_due += ledger["balanceDue"]
            sum_after_due += new_due

            items_payload.append({
                "admissionNo": adm_no,
                "totalFee": new_total,
                "iitFee": new_iit,
                "concession": new_conc,
            })
            affected_items.append(f"{stu.get('studentName')} ({adm_no}): {_ai_format_inr(cur_val)} → {_ai_format_inr(new_val)} (Due: {_ai_format_inr(new_due)})")

        if not items_payload:
            return _no_store_json({"type": "answer", "reply": "No eligible students found for that fee update (IIT Fee only applies to Class 6–9 Sec D).", "highlights": [], "columns": [], "rows": [], "suggested_followups": []})

        field_label = "Tuition / Annual Fee" if target_field == "totalFee" else ("Concession" if target_field == "concession" else "IIT Fee")
        n_cnt = len(items_payload)
        avg_b = round(sum_before_field / n_cnt, 2)
        is_bulk = n_cnt > 1

        if fee_mode == "add":
            action_desc = f"Add {_ai_format_inr(val_amt)} to {field_label}"
            per_student_chg = f"+{_ai_format_inr(val_amt)} per student (Total: {_ai_format_inr(sum_after_field)})"
        elif fee_mode == "reduce":
            action_desc = f"Reduce {field_label} by {_ai_format_inr(val_amt)}"
            per_student_chg = f"-{_ai_format_inr(val_amt)} per student (Total: {_ai_format_inr(sum_after_field)})"
        elif fee_mode == "clear":
            action_desc = f"Reset {field_label} to ₹0"
            per_student_chg = "₹0 per student (Total: ₹0)"
        else:
            action_desc = f"Set {field_label} to {_ai_format_inr(val_amt)}"
            per_student_chg = f"{_ai_format_inr(val_amt)} per student (Total: {_ai_format_inr(sum_after_field)})"

        return _no_store_json({
            "type": "action_preview",
            "reply": f"Ready to {action_desc.lower()} for {scope['scope_label']}:",
            "action_id": f"act_{uuid.uuid4().hex[:10]}",
            "action_type": "set_fee_structure",
            "isDestructive": fee_mode == "clear" or n_cnt > 10,
            "scopeBadge": f"{'BULK' if is_bulk else 'SINGLE'} • {n_cnt} record{'s' if n_cnt != 1 else ''}",
            "affectedItems": affected_items if is_bulk else [],
            "summary": f"{action_desc} across {scope['scope_label']}",
            "changes": [
                {"field": "Target Scope", "before": scope["scope_label"], "after": f"{n_cnt} student(s)"},
                {"field": field_label, "before": f"{_ai_format_inr(avg_b)} avg (Total {_ai_format_inr(sum_before_field)})", "after": per_student_chg},
                {"field": "Total Balance Due", "before": _ai_format_inr(sum_before_due), "after": _ai_format_inr(sum_after_due)},
            ],
            "payload": {
                "mode": "bulk_structure",
                "feeMode": fee_mode,
                "field": target_field,
                "value": val_amt,
                "items": items_payload,
            },
        })

    # 8. add_student / add_students (Principal Only — 1 OR multiple)
    if action_type in ("add_student", "add_students"):
        all_students = _sort_erp_students([_ai_normalize_student_dict(s) for s in _load_erp_collection("erp_students", ERP_STUDENTS_TMP_FILE)])
        batch_in = params.get("students_to_add") if isinstance(params.get("students_to_add"), list) else []
        if not batch_in:
            stu_name = str(params.get("student_name") or params.get("student_query") or "").strip()
            grade = _normalize_erp_grade(params.get("grade")) if params.get("grade") else ""
            section = _normalize_erp_section(params.get("section") or "A")
            if not stu_name or not grade:
                return _no_store_json({
                    "type": "clarify",
                    "reply": "To add student(s), please share Full Name and Class (plus optional Section, Roll No, Phone, Gender). Example: 'Add student Ravi Kumar to Class 7 A, male, phone 9876543210'.",
                    "options": [], "highlights": [], "columns": [], "rows": [],
                    "suggested_followups": ["Add student Ravi Kumar to Class 7 A, male, phone 9876543210"],
                })
            batch_in = [{
                "admissionNo": params.get("admission_no"),
                "rollNo": params.get("roll_no"),
                "studentName": stu_name,
                "grade": grade,
                "section": section,
                "gender": params.get("gender") or "Male",
                "phone": params.get("phone") or "",
                "guardianName": params.get("guardian_name") or "",
                "birthDate": params.get("birth_date") or "2015-01-01",
                "address": params.get("address") or "",
            }]

        sim_students = list(all_students)
        existing_adms = {_stu_adm(s) for s in sim_students}
        prepared = []
        affected_items = []
        for item in batch_in:
            if not isinstance(item, dict):
                continue
            s_name = str(item.get("studentName") or "").strip()
            s_grade = _normalize_erp_grade(item.get("grade") or params.get("grade"))
            s_sec = _normalize_erp_section(item.get("section") or params.get("section") or "A")
            if not s_name or not s_grade:
                continue
            adm_no = str(item.get("admissionNo") or "").strip().upper() or _next_admission_no(sim_students)
            if adm_no in existing_adms:
                return _no_store_json({"type": "clarify", "reply": f"Admission No. {adm_no} already exists. Please use another Admission No. or omit it to auto-generate.", "options": [], "highlights": [], "columns": [], "rows": [], "suggested_followups": []})
            roll_no = str(item.get("rollNo") or "").strip() or _next_roll_no(sim_students, s_grade, s_sec)
            gender = "Female" if str(item.get("gender") or "").strip().lower() == "female" else "Male"
            b_date = _normalize_dob(item.get("birthDate") or "2015-01-01") or "2015-01-01"
            rec = {
                "admissionNo": adm_no, "rollNo": roll_no, "studentName": s_name,
                "grade": s_grade, "section": s_sec, "gender": gender,
                "phone": str(item.get("phone") or "").strip(),
                "guardianName": str(item.get("guardianName") or "").strip(),
                "birthDate": b_date, "address": str(item.get("address") or "").strip(),
            }
            sim_students.append(rec)
            existing_adms.add(adm_no)
            prepared.append(rec)
            affected_items.append(f"{s_name} ({adm_no}) • {s_grade} Sec {s_sec} Roll {roll_no}")

        if not prepared:
            return _no_store_json({"type": "clarify", "reply": "Could not parse student name and class. Please try again.", "options": [], "highlights": [], "columns": [], "rows": [], "suggested_followups": []})

        if len(prepared) == 1:
            p0 = prepared[0]
            return _no_store_json({
                "type": "action_preview",
                "reply": f"Ready to add new student {p0['studentName']} to {p0['grade']} - Section {p0['section']}:",
                "action_id": f"act_{uuid.uuid4().hex[:10]}",
                "action_type": "add_student",
                "scopeBadge": "SINGLE • 1 student",
                "summary": f"Add student {p0['studentName']} ({p0['admissionNo']}, {p0['grade']} - Sec {p0['section']})",
                "changes": [
                    {"field": "Admission No", "before": "(New)", "after": p0["admissionNo"]},
                    {"field": "Student Name", "before": "—", "after": p0["studentName"]},
                    {"field": "Class & Section", "before": "—", "after": f"{p0['grade']} - Section {p0['section']} (Roll {p0['rollNo']})"},
                    {"field": "Gender / Phone", "before": "—", "after": f"{p0['gender']} / {p0['phone'] or '—'}"},
                    {"field": "Date of Birth", "before": "—", "after": p0["birthDate"]},
                ],
                "payload": {**p0, "students": prepared},
            })
        return _no_store_json({
            "type": "action_preview",
            "reply": f"Ready to add {len(prepared)} new students:",
            "action_id": f"act_{uuid.uuid4().hex[:10]}",
            "action_type": "add_students",
            "isDestructive": len(prepared) > 10,
            "scopeBadge": f"BULK • {len(prepared)} students",
            "affectedItems": affected_items,
            "summary": f"Add {len(prepared)} new students to ERP",
            "changes": [{"field": "New Students", "before": "—", "after": f"{len(prepared)} student records"}],
            "payload": {"students": prepared},
        })

    # 9. delete_student / delete_students (Principal Only — single OR bulk)
    if action_type in ("delete_student", "delete_students"):
        all_students = _sort_erp_students([_ai_normalize_student_dict(s) for s in _load_erp_collection("erp_students", ERP_STUDENTS_TMP_FILE)])
        scope = _ai_resolve_target_scope(params, raw_message, user, all_students, history=history, allow_single_from_history=False)
        if scope["status"] in ("disambiguate", "not_found", "empty", "forbidden"):
            return scope["response"]
        if scope["status"] != "ok":
            return _no_store_json({
                "type": "clarify",
                "reply": "Which student, section, or class would you like to delete? Please provide the Admission No., name, or class-section.",
                "options": [], "highlights": [], "columns": [], "rows": [],
                "suggested_followups": ["List all students"],
            })

        target_students = scope["students"]
        adms = [_stu_adm(s) for s in target_students]
        affected_items = [
            f"{s.get('studentName')} ({_stu_adm(s)}) — {s.get('grade')} Sec {s.get('section') or 'A'}, Phone: {s.get('phone') or '—'}"
            for s in target_students
        ]
        is_bulk = len(target_students) > 1
        return _no_store_json({
            "type": "action_preview",
            "reply": (
                f"Warning: Confirm permanently deleting student {target_students[0].get('studentName')} ({adms[0]}):"
                if not is_bulk
                else f"Warning: Confirm permanently deleting {len(target_students)} students ({scope['scope_label']}):"
            ),
            "action_id": f"act_{uuid.uuid4().hex[:10]}",
            "action_type": "delete_students" if is_bulk else "delete_student",
            "isDestructive": True,
            "scopeBadge": scope["scope_badge"],
            "affectedItems": affected_items,
            "summary": (
                f"Permanently delete student {target_students[0].get('studentName')} ({adms[0]})"
                if not is_bulk
                else f"Permanently delete {len(target_students)} students ({scope['scope_label']})"
            ),
            "changes": (
                [
                    {"field": "Student", "before": f"{target_students[0].get('studentName')} ({adms[0]})", "after": "Permanently Deleted"},
                    {"field": "Class & Roll", "before": f"{target_students[0].get('grade')} - Sec {target_students[0].get('section') or 'A'} (Roll {target_students[0].get('rollNo') or '—'})", "after": "Removed"},
                ]
                if not is_bulk
                else [
                    {"field": "Target Scope", "before": scope["scope_label"], "after": f"{len(target_students)} student(s) permanently deleted"},
                ]
            ),
            "payload": {"admissionNo": adms[0], "admissionNos": adms, "studentName": target_students[0].get("studentName")},
        })

    # 10. update_student / update_students / update_student_details (Principal Only — single OR bulk, promotion, transfers, IIT track, optional clears)
    if action_type in ("update_student", "update_students", "update_student_details"):
        all_students = _sort_erp_students([_ai_normalize_student_dict(s) for s in _load_erp_collection("erp_students", ERP_STUDENTS_TMP_FILE)])
        scope = _ai_resolve_target_scope(params, raw_message, user, all_students, history=history)
        if scope["status"] in ("disambiguate", "not_found", "empty", "forbidden"):
            return scope["response"]
        if scope["status"] != "ok":
            return _no_store_json({
                "type": "clarify",
                "reply": "Which student, section, or class would you like to update? Please provide a student name, Admission No., or class/section.",
                "options": [], "highlights": [], "columns": [], "rows": [],
                "suggested_followups": ["List all students"],
            })

        target_students = scope["students"]
        raw_updates = dict(params.get("student_updates") if isinstance(params.get("student_updates"), dict) else {})
        if params.get("promote_grade"):
            raw_updates["grade"] = params.get("promote_grade")
        if params.get("promote_section"):
            raw_updates["section"] = params.get("promote_section")

        canon_raw_updates = {}
        explicit_empty_fields = []
        wants_iit_track = None
        if "stream" in raw_updates:
            wants_iit_track = str(raw_updates.pop("stream") or "").strip().upper() == "IIT"

        for r_key, r_val in raw_updates.items():
            ck = _ai_canonical_student_field(r_key) or str(r_key or "").strip()
            if not ck:
                continue
            if r_val is None or str(r_val).strip() == "":
                if ck not in explicit_empty_fields:
                    explicit_empty_fields.append(ck)
            else:
                canon_raw_updates[ck] = r_val

        for p_key, f_key in (("phone", "phone"), ("guardian_name", "guardianName"), ("birth_date", "birthDate"), ("address", "address"), ("gender", "gender")):
            if f_key not in canon_raw_updates and params.get(p_key):
                canon_raw_updates[f_key] = params.get(p_key)

        clear_fields_canon = []
        for cf in req_clear_fields + explicit_empty_fields:
            ck = _ai_canonical_student_field(cf) or str(cf or "").strip()
            if ck and ck not in clear_fields_canon:
                clear_fields_canon.append(ck)

        # Reject clearing compulsory fields cleanly (no clarify loop!)
        for cf in clear_fields_canon:
            if cf in _AI_STUDENT_COMPULSORY_FIELDS:
                comp_label = _AI_STUDENT_COMPULSORY_FIELDS[cf]
                return _ai_unable_to_clear_response(
                    comp_label,
                    "You can replace it with a new value or delete the student record(s) instead.",
                )

        if wants_iit_track is True:
            non_iit_grades = [s for s in target_students if not is_iit_eligible(_stu_grade(s), "D")]
            if non_iit_grades:
                return _no_store_json({
                    "type": "answer",
                    "reply": "I'm unable to do that because the IIT Foundation track in Vijaya Bharathi School only applies to Class 6 through Class 9 Section D.",
                    "highlights": [], "columns": [], "rows": [], "suggested_followups": [],
                })
            canon_raw_updates["section"] = "D"
        elif wants_iit_track is False:
            if "section" not in canon_raw_updates:
                canon_raw_updates["section"] = "A"

        validated_updates = {}
        allowed_fields = tuple(_AI_STUDENT_COMPULSORY_FIELDS.keys()) + tuple(_AI_STUDENT_OPTIONAL_FIELDS.keys())
        for field in allowed_fields:
            if field in clear_fields_canon and field in _AI_STUDENT_OPTIONAL_FIELDS:
                validated_updates[field] = ""
                continue
            if field not in canon_raw_updates:
                continue
            val = canon_raw_updates.get(field)
            if val is None or str(val).strip() == "":
                continue
            val_str = str(val).strip()
            if field == "grade":
                val_str = _normalize_erp_grade(val_str)
                if not val_str:
                    return _no_store_json({"type": "answer", "reply": f"Invalid grade '{val}'. Please use LKG, UKG, or Class 1–Class 10.", "highlights": [], "columns": [], "rows": [], "suggested_followups": []})
            elif field == "section":
                val_str = _normalize_erp_section(val_str)
            elif field == "birthDate":
                val_str = _normalize_dob(val_str)
                if not val_str:
                    return _no_store_json({"type": "answer", "reply": "Invalid Date of Birth format. Please use YYYY-MM-DD.", "highlights": [], "columns": [], "rows": [], "suggested_followups": []})
            elif field == "gender":
                val_str = "Female" if val_str.lower() == "female" else "Male"
            elif field == "status":
                val_str = "Inactive" if val_str.lower() == "inactive" else "Active"
            validated_updates[field] = val_str

        if not validated_updates:
            if clear_req and not clear_fields_canon:
                return _no_store_json({
                    "type": "clarify",
                    "reply": f"Which optional field would you like to clear for {scope['scope_label']} — Phone, Guardian Name, Email, Address, Date of Birth, Roll No, or Notes?",
                    "options": [], "highlights": [], "columns": [], "rows": [], "suggested_followups": [],
                })
            s0 = target_students[0]
            adm0 = _stu_adm(s0)
            return _no_store_json({
                "type": "clarify",
                "reply": f"What new value would you like to set for {scope['scope_label']}?",
                "options": [f"Update phone for {adm0} to 9876543210"],
                "highlights": [], "columns": [], "rows": [],
                "suggested_followups": [f"Update phone for {adm0} to 9876543210"],
            })

        updates_list = []
        affected_items = []
        single_changes = []
        for stu in target_students:
            adm_no = _stu_adm(stu)
            stu_upd = {}
            stu_chg_parts = []
            for f_key, new_v in validated_updates.items():
                old_raw = str(stu.get(f_key) or "").strip()
                if old_raw == new_v:
                    continue
                stu_upd[f_key] = new_v
                disp_old = old_raw or "—"
                disp_new = "— (Empty)" if new_v == "" else new_v
                stu_chg_parts.append(f"{f_key}: {disp_old} → {disp_new}")
                if len(target_students) == 1:
                    single_changes.append({"field": f_key, "before": disp_old, "after": disp_new})
            if stu_upd:
                updates_list.append({"admissionNo": adm_no, "updates": stu_upd})
                affected_items.append(f"{stu.get('studentName')} ({adm_no}): {', '.join(stu_chg_parts)}")

        if not updates_list:
            return _no_store_json({
                "type": "answer",
                "reply": f"All {len(target_students)} student(s) in {scope['scope_label']} already have those exact values (or are already empty).",
                "highlights": [], "columns": [], "rows": [], "suggested_followups": ["List all students"],
            })

        is_bulk = len(updates_list) > 1 or scope["is_bulk"]
        if not is_bulk:
            s0 = target_students[0]
            return _no_store_json({
                "type": "action_preview",
                "reply": f"Ready to update student profile for {s0.get('studentName')} ({_stu_adm(s0)}):",
                "action_id": f"act_{uuid.uuid4().hex[:10]}",
                "action_type": "update_student",
                "scopeBadge": "SINGLE • 1 record",
                "summary": f"Update {len(single_changes)} field(s) for {s0.get('studentName')} ({_stu_adm(s0)})",
                "changes": single_changes,
                "payload": {"admissionNo": _stu_adm(s0), "updates": updates_list[0]["updates"], "updatesList": updates_list},
            })

        bulk_changes = [
            {"field": "Target Scope", "before": scope["scope_label"], "after": f"{len(updates_list)} student(s) modified"},
            *[
                {"field": f_k, "before": "Various / Current", "after": "— (Empty)" if n_v == "" else n_v}
                for f_k, n_v in validated_updates.items()
            ],
        ]
        return _no_store_json({
            "type": "action_preview",
            "reply": f"Ready to apply bulk student updates across {len(updates_list)} student(s):",
            "action_id": f"act_{uuid.uuid4().hex[:10]}",
            "action_type": "update_students",
            "isDestructive": len(updates_list) > 10 or any(v == "" for v in validated_updates.values()),
            "scopeBadge": scope["scope_badge"],
            "affectedItems": affected_items,
            "summary": f"Bulk update {len(updates_list)} students ({scope['scope_label']})",
            "changes": bulk_changes,
            "payload": {"updatesList": updates_list},
        })

    # 11. manage_teachers (Principal Only — create, update, bulk-update, activate/deactivate, delete)
    if action_type == "manage_teachers":
        t_act = str(params.get("teacher_action") or "").strip().lower()
        t_scope = str(params.get("teacher_scope") or "single").strip().lower()
        teachers = [_format_teacher_record(t) for t in _get_all_teachers()]

        if not t_act:
            return _no_store_json({
                "type": "clarify",
                "reply": "What teacher account action would you like to perform (create, reassign class/section, reset password, activate/deactivate, or delete)?",
                "options": ["List all teachers"],
                "highlights": [], "columns": [], "rows": [],
                "suggested_followups": ["List all teachers"],
            })

        if t_act == "create":
            uname = str(params.get("teacher_username") or "").strip().lower()
            tname = str(params.get("teacher_name") or "").strip()
            tpw = str(params.get("teacher_password") or "").strip()
            tgrade = _parse_teacher_grade_scope(params.get("teacher_grade") or params.get("grade"))
            tsec = _parse_teacher_section_scope(params.get("teacher_section") or params.get("section") or "A")
            ttitle = str(params.get("teacher_title") or "Class Teacher").strip() or "Class Teacher"
            if not uname and tname:
                uname = re.sub(r"[^a-z0-9._-]", "", tname.lower().replace(" ", "."))[:30]
            if not uname or not tname or not tpw or not tgrade or not tsec:
                return _no_store_json({
                    "type": "clarify",
                    "reply": "To create a teacher account, please provide Name, Login ID (username), Password, Assigned Class, and Assigned Section.",
                    "options": [], "highlights": [], "columns": [], "rows": [],
                    "suggested_followups": ["List all teachers"],
                })
            if any(t["username"] == uname for t in teachers) or uname == "principal":
                return _no_store_json({"type": "answer", "reply": f"Teacher Login ID '{uname}' already exists or is reserved.", "highlights": [], "columns": [], "rows": [], "suggested_followups": ["List all teachers"]})
            return _no_store_json({
                "type": "action_preview",
                "reply": f"Ready to create teacher login '{uname}':",
                "action_id": f"act_{uuid.uuid4().hex[:10]}",
                "action_type": "manage_teachers",
                "scopeBadge": "SINGLE • 1 teacher",
                "summary": f"Create teacher account {tname} ({uname}) for {tgrade} - Sec {tsec}",
                "changes": [
                    {"field": "Login ID", "before": "(New)", "after": uname},
                    {"field": "Name & Title", "before": "—", "after": f"{tname} ({ttitle})"},
                    {"field": "Assigned Scope", "before": "—", "after": f"{tgrade} - Sec {tsec}"},
                ],
                "payload": {"teacherAction": "create", "teacher": {"username": uname, "password": tpw, "name": tname, "title": ttitle, "assignedGrade": tgrade, "assignedSection": tsec, "status": "Active"}},
            })

        matched_teachers = []
        if t_scope == "all":
            matched_teachers = list(teachers)
        else:
            u_q = str(params.get("teacher_username") or "").strip().lower()
            n_q = str(params.get("teacher_name") or "").strip().lower()
            matched_teachers = [
                t for t in teachers
                if (u_q and t["username"] == u_q) or (n_q and n_q in t["name"].lower()) or (n_q and n_q in t["username"])
            ]

        if not matched_teachers:
            rows = [[t["username"], t["name"], f"{t['assignedGrade']} - {t['assignedSection']}", t["status"]] for t in teachers]
            return _no_store_json({
                "type": "clarify",
                "reply": "Which teacher account(s) would you like to update? Pick a username below or say 'all teachers':",
                "options": [f"Deactivate teacher {t['username']}" for t in teachers[:3]],
                "highlights": [], "columns": ["Username", "Name", "Scope", "Status"] if rows else [], "rows": rows,
                "suggested_followups": ["List all teachers"],
            })

        t_updates = {}
        if t_act == "activate":
            t_updates["status"] = "Active"
        elif t_act == "deactivate":
            t_updates["status"] = "Inactive"
        else:
            if params.get("teacher_password"):
                t_updates["password"] = str(params.get("teacher_password")).strip()
            if params.get("teacher_grade") or params.get("grade"):
                tg = _parse_teacher_grade_scope(params.get("teacher_grade") or params.get("grade"))
                if tg:
                    t_updates["assignedGrade"] = tg
            if params.get("teacher_section") or params.get("section"):
                ts = _parse_teacher_section_scope(params.get("teacher_section") or params.get("section"))
                if ts:
                    t_updates["assignedSection"] = ts
            if params.get("teacher_title"):
                t_updates["title"] = str(params.get("teacher_title")).strip()

        if t_act != "delete" and not t_updates:
            return _no_store_json({"type": "clarify", "reply": f"What would you like to update for teacher(s) {', '.join(t['name'] for t in matched_teachers[:3])} (class/section, password, or Active/Inactive status)?", "options": [], "highlights": [], "columns": [], "rows": [], "suggested_followups": ["List all teachers"]})

        affected_items = [f"{t['name']} ({t['username']}) • {t['assignedGrade']} Sec {t['assignedSection']} [{t['status']}]" for t in matched_teachers]
        return _no_store_json({
            "type": "action_preview",
            "reply": f"Ready to {t_act} {len(matched_teachers)} teacher account(s) (existing attendance & marks records remain preserved):",
            "action_id": f"act_{uuid.uuid4().hex[:10]}",
            "action_type": "manage_teachers",
            "isDestructive": t_act == "delete" or len(matched_teachers) > 10,
            "scopeBadge": f"{'BULK' if len(matched_teachers) > 1 else 'SINGLE'} • {len(matched_teachers)} teacher(s)",
            "affectedItems": affected_items,
            "summary": f"{t_act.title()} {len(matched_teachers)} teacher account(s)",
            "changes": [{"field": "Teacher Account(s)", "before": f"{len(matched_teachers)} teacher(s)", "after": "Deleted" if t_act == "delete" else ", ".join(f"{k}={v if k != 'password' else '******'}" for k, v in t_updates.items())}],
            "payload": {"teacherAction": t_act, "usernames": [t["username"] for t in matched_teachers], "updates": t_updates},
        })

    return _no_store_json({
        "type": "clarify",
        "reply": f"The command '{action_type}' is not supported via AI Assistant. Please try rephrasing or use the ERP screen directly.",
        "options": [],
        "highlights": [],
        "columns": [],
        "rows": [],
        "suggested_followups": ["List all notices", "Today's attendance"],
    })


def _ai_extract_history_candidates(history):
    """Extract student labels from the most recent assistant disambiguation message in history."""
    if not isinstance(history, list):
        return []
    for item in reversed(history):
        if not isinstance(item, dict):
            continue
        role_raw = str(item.get("role") or "").strip().lower()
        if role_raw not in ("assistant", "model"):
            continue

        extracted = []
        opts = item.get("options") if isinstance(item.get("options"), list) else []
        for opt in opts:
            opt_s = str(opt or "").strip()
            if re.search(r"\b(?:all of them|them all)\b", opt_s, re.IGNORECASE):
                continue
            m_opt = re.match(r"^(?:Mark|Set)\s+(.+?)\s+(?:absent|present)\b", opt_s, re.IGNORECASE)
            if m_opt:
                extracted.append(m_opt.group(1).strip())
        if extracted:
            return extracted

        txt = str(item.get("text") or item.get("content") or "")
        for line in txt.splitlines():
            m_line = re.match(r"^\s*\d+\.\s+(.+?)\s+—\s+Roll\s+([^(\n]+?)\s*\(([^)]+)\)\s*$", line.strip())
            if m_line:
                name_p = m_line.group(1).strip()
                roll_p = m_line.group(2).strip()
                cls_sec_p = m_line.group(3).replace(" - Sec ", " ").strip()
                extracted.append(f"{name_p} (Roll {roll_p}, {cls_sec_p})")
        if extracted:
            return extracted
    return []


def _run_erp_ai_assistant_core(user, message, history):
    """Unified ERP AI Read + Single/Bulk Write planner & preview generator."""
    role = user.get("role")
    today_ist = _ist_today_str()
    settings = load_settings()
    api_key = _resolve_gemini_api_key(settings)

    # Support follow-ups like "check remaining sections" / "search all sections"
    effective_message = message
    clear_section_filter = False
    clear_grade_filter = False
    low_msg = message.lower()
    if re.search(r"\b(?:check|search|try|look(?:\s+in)?)\s+(?:the\s+)?(?:remaining|other|all)\s+(?:sections?|classes?)\b|\b(?:remaining|all)\s+sections?\b", low_msg):
        clear_section_filter = True
        if "class" in low_msg:
            clear_grade_filter = True
        for h_item in reversed(history):
            if not isinstance(h_item, dict):
                continue
            if str(h_item.get("role") or "").strip().lower() == "user":
                cand_msg = str(h_item.get("text") or h_item.get("content") or "").strip()
                if cand_msg and not re.search(r"\b(?:remaining|other|all)\s+(?:sections?|classes?)\b", cand_msg.lower()):
                    effective_message = cand_msg
                    break

    plan = None
    gemini_error_reason = ""
    came_from_gemini = False
    if api_key:
        try:
            sys_prompt = _ai_build_system_instruction(user, today_ist)
            raw_ai_text, _ = _call_erp_ai_gemini(api_key, sys_prompt, history, effective_message)
            parsed = _ai_extract_json_object(raw_ai_text)
            if isinstance(parsed, dict) and parsed.get("intent"):
                plan = parsed
                came_from_gemini = True
            else:
                gemini_error_reason = "AI planner returned non-JSON output"
                print(f"ERP AI Gemini malformed output fallback triggered.")
        except Exception as e:
            gemini_error_reason = _sanitize_error_reason(e, api_key)
            print(f"ERP AI Gemini fallback triggered: {gemini_error_reason}")

    fallback_plan = _ai_fallback_plan(effective_message, user, today_ist, history=history)
    if plan is None:
        plan = fallback_plan
    elif came_from_gemini:
        # Enforce deterministic routing for class_strength, list_admission_requests, and seat_availability
        # so Gemini never falls back to school_overview or confuses admission requests with seat counts.
        fb_qt = str(fallback_plan.get("query_type") or "").lower()
        gm_qt = str(plan.get("query_type") or "").lower()
        if str(fallback_plan.get("intent") or "") == "read" and fb_qt in ("class_strength", "list_admission_requests", "seat_availability"):
            if str(plan.get("intent") or "").lower() in ("read", "clarify", "unknown") and gm_qt != fb_qt:
                plan = fallback_plan
                came_from_gemini = False
        # Never let Gemini loop with a clarify prompt when the user asked to remove/clear/keep empty
        elif _ai_is_clear_intent(effective_message) and str(fallback_plan.get("intent") or "") == "write":
            fb_action = str(fallback_plan.get("action_type") or "")
            gm_intent = str(plan.get("intent") or "").lower()
            if gm_intent == "clarify" or gm_intent == "unknown":
                plan = fallback_plan
                came_from_gemini = False
            elif gm_intent == "write" and fb_action in ("update_student", "edit_notice", "update_fee", "update_marks", "mark_attendance", "update_vacancies"):
                gm_params = plan.setdefault("params", {}) if isinstance(plan.get("params"), dict) else {}
                fb_params = fallback_plan.get("params") or {}
                if not gm_params.get("clear_fields") and fb_params.get("clear_fields"):
                    gm_params["clear_fields"] = fb_params["clear_fields"]
                if not gm_params.get("admission_no") and fb_params.get("admission_no"):
                    gm_params["admission_no"] = fb_params["admission_no"]
                if not gm_params.get("student_query") and fb_params.get("student_query"):
                    gm_params["student_query"] = fb_params["student_query"]
                if not gm_params.get("notice_title") and fb_params.get("notice_title"):
                    gm_params["notice_title"] = fb_params["notice_title"]
        # Never let Gemini prematurely ask for class/section/date before searching Firestore, or fail on a follow-up scope reply
        elif str(plan.get("intent") or "").lower() in ("clarify", "unknown") and str(fallback_plan.get("intent") or "") in ("read", "write"):
            clar_reply = str(plan.get("reply") or "").lower()
            if (
                str(plan.get("intent") or "").lower() == "unknown"
                or any(k in clar_reply for k in ("class", "section", "which date", "what date", "specify", "student", "which fee"))
            ):
                plan = fallback_plan
                came_from_gemini = False

    # Prevent hallucinated section/grade from narrowing searches when user omitted them
    params_obj = plan.setdefault("params", {}) if isinstance(plan, dict) else {}
    if isinstance(params_obj, dict):
        txt_grade, txt_sec = _ai_extract_grade_section_from_text(effective_message)
        if clear_section_filter:
            params_obj["section"] = ""
        elif came_from_gemini and not txt_sec and not re.search(r"\bmy\s+section\b", effective_message, re.IGNORECASE):
            params_obj["section"] = ""
        if clear_grade_filter:
            params_obj["grade"] = ""
        elif came_from_gemini and not txt_grade and not re.search(r"\bmy\s+(?:class|section)\b", effective_message, re.IGNORECASE):
            params_obj["grade"] = ""

        # Resolve "Mark ALL of them absent/present today" from recent disambiguation history
        for list_key in ("absent_students", "present_students"):
            cur_list = params_obj.get(list_key)
            if isinstance(cur_list, list) and any(
                x == "__ALL_FROM_HISTORY__" or re.fullmatch(r"(?:all\s+of\s+them|them\s+all)", str(x or "").strip(), re.IGNORECASE)
                for x in cur_list
            ):
                hist_cands = _ai_extract_history_candidates(history)
                if hist_cands:
                    params_obj[list_key] = hist_cands
                    params_obj["grade"] = ""
                    params_obj["section"] = ""
                else:
                    params_obj[list_key] = []

    # Strict RBAC validation (runs regardless of Gemini output)
    rbac_err = _ai_check_teacher_rbac(user, plan, effective_message)
    if rbac_err:
        return _no_store_json({"error": rbac_err[0], "reply": rbac_err[0], "type": "forbidden"}, rbac_err[1])

    intent = str(plan.get("intent") or "unknown").strip().lower()
    if intent == "chat":
        return _no_store_json({
            "type": "answer",
            "reply": str(plan.get("reply") or "Hello! How can I assist you with school ERP data today?"),
            "highlights": [],
            "columns": [],
            "rows": [],
            "suggested_followups": (
                plan.get("suggested_followups")
                if isinstance(plan.get("suggested_followups"), list) and plan.get("suggested_followups")
                else (
                    ["Today's attendance", "List all notices", "Class-wise pending fees", "Close admissions"]
                    if role == "principal"
                    else ["Mark my section present today", "Students below 75% in my class"]
                )
            ),
        })

    if intent == "clarify":
        reply_txt = str(plan.get("reply") or "Could you clarify what you would like to view or update?").strip()
        followups = plan.get("suggested_followups") if isinstance(plan.get("suggested_followups"), list) else []
        return _no_store_json({
            "type": "clarify",
            "reply": reply_txt,
            "options": followups,
            "highlights": [],
            "columns": [],
            "rows": [],
            "suggested_followups": followups,
        })

    if intent == "unknown":
        examples = (
            [
                "List all notices",
                "Delete all notices",
                "Today's attendance",
                "Students without phone numbers",
                "Class-wise pending fees",
            ]
            if role == "principal"
            else [
                "Today's attendance",
                "Students below 75% in my class",
                "Mark my section present today",
            ]
        )
        prefix = (
            f"I couldn't parse that request cleanly ({gemini_error_reason}). "
            if gemini_error_reason
            else "I didn't recognize that exact command. "
        )
        return _no_store_json({
            "type": "clarify",
            "reply": (
                f"{prefix}Please rephrase with the specific action or data you need — for example: "
                + ("'List all notices', 'Delete all notices', 'Find student Ravi', 'Update phone for VBHS-2601 to 9876543210', or 'Today's attendance'."
                   if role == "principal"
                   else "'Today's attendance', 'Students below 75% in my class', 'Mark Aarav absent today', or 'Update FA-1 Maths marks for Aarav to 22'.")
            ),
            "options": examples,
            "highlights": [],
            "columns": [],
            "rows": [],
            "suggested_followups": examples,
        })

    if intent == "write":
        return _ai_prepare_write_preview(user, plan, effective_message, history=history)

    return _no_store_json(_ai_handle_read_query(user, plan, effective_message))


@app.route("/api/erp/ai-assistant", methods=["POST"])
def erp_ai_assistant_route():
    user = verify_erp_token()
    if not user:
        return _no_store_json({"error": "Unauthorized. Please log in to the ERP."}, 401)

    role = user.get("role")
    if role not in ("principal", "teacher"):
        return _no_store_json({"error": "Forbidden. AI Assistant is restricted to Principal and Class Teachers."}, 403)

    if role == "teacher" and (not str(user.get("assignedGrade") or "").strip() or not str(user.get("assignedSection") or "").strip()):
        return _no_store_json({"error": "No class/section scope assigned to your teacher account. Contact Principal."}, 403)

    _ensure_erp_seeded()
    data = request.get_json(silent=True) or {}
    message = str(data.get("message") or "").strip()
    history = data.get("history") if isinstance(data.get("history"), list) else []

    if not message:
        return _no_store_json({"error": "Message is required."}, 400)

    return _run_erp_ai_assistant_core(user, message, history)


def _extract_uploaded_media_payload(file_field_names, b64_field_names, default_mime):
    """Extract raw media bytes and mimeType from either multipart/form-data or JSON base64."""
    media_bytes = b""
    mime_type = default_mime
    meta = {}

    if request.files:
        file_obj = None
        for fname in file_field_names:
            if fname in request.files and request.files[fname]:
                file_obj = request.files[fname]
                break
        if file_obj is not None:
            media_bytes = file_obj.read() or b""
            mime_type = str(file_obj.mimetype or default_mime).split(";")[0].strip() or default_mime
        meta = request.form.to_dict() if request.form else {}
    else:
        data = request.get_json(silent=True) or {}
        meta = data if isinstance(data, dict) else {}
        raw_b64 = ""
        for bkey in b64_field_names:
            if data.get(bkey):
                raw_b64 = str(data.get(bkey) or "").strip()
                break
        if raw_b64.startswith("data:") and ";base64," in raw_b64:
            header_part, raw_b64 = raw_b64.split(";base64,", 1)
            extracted_mime = header_part[5:].strip()
            if extracted_mime:
                mime_type = extracted_mime
        elif data.get("mimeType") or data.get("mime_type"):
            mime_type = str(data.get("mimeType") or data.get("mime_type")).split(";")[0].strip() or default_mime
        if raw_b64:
            try:
                media_bytes = base64.b64decode(raw_b64, validate=False)
            except Exception:
                media_bytes = b""

    return media_bytes, mime_type, meta


def _parse_scan_subject_from_text(raw_text):
    low = str(raw_text or "").lower()
    for subj in list(BASE_EXAM_SUBJECTS) + ["IIT"]:
        if subj.lower() in low:
            return subj
    if any(w in low for w in ("math", "maths", "mathematics")):
        return "Mathematics"
    if "social" in low:
        return "Social Studies"
    if "bio" in low:
        return "Biology"
    if "phy" in low:
        return "Physics"
    if "chem" in low:
        return "Chemistry"
    if "sci" in low:
        return "Science"
    if "eng" in low:
        return "English"
    if "tel" in low:
        return "Telugu"
    if "hin" in low:
        return "Hindi"
    return ""


def _normalize_phone_digits(raw_phone):
    digits = re.sub(r"\D", "", str(raw_phone or ""))
    if len(digits) > 10:
        return digits[-10:]
    return digits


@app.route("/api/erp/ai-assistant/scan-register", methods=["POST"])
def erp_ai_assistant_scan_register_route():
    user = verify_erp_token()
    if not user:
        return _no_store_json({"error": "Unauthorized. Please log in to the ERP."}, 401)

    role = user.get("role")
    if role not in ("principal", "teacher"):
        return _no_store_json({"error": "Forbidden. AI Photo Scan is restricted to Principal and Class Teachers."}, 403)

    if role == "teacher" and (not str(user.get("assignedGrade") or "").strip() or not str(user.get("assignedSection") or "").strip()):
        return _no_store_json({"error": "No class/section scope assigned to your teacher account. Contact Principal."}, 403)

    _ensure_erp_seeded()
    image_bytes, mime_type, meta = _extract_uploaded_media_payload(
        ("image", "file", "photo"),
        ("imageBase64", "image_base64", "image"),
        "image/jpeg",
    )
    if not image_bytes:
        return _no_store_json({"error": "Photo is required."}, 400)
    if len(image_bytes) > 5 * 1024 * 1024:
        return _no_store_json({"error": "Image file is too large (max 5 MB after compression)."}, 413)

    hint = str(meta.get("hint") or "").strip()
    raw_class = str(meta.get("class_name") or meta.get("grade") or "").strip()
    raw_sec = str(meta.get("section") or "").strip()
    raw_exam = str(meta.get("exam_type") or meta.get("examName") or "").strip()
    raw_subj = str(meta.get("subject") or "").strip()
    raw_date = str(meta.get("date") or "").strip()

    hint_grade, hint_sec = _ai_extract_grade_section_from_text(f"{raw_class} {raw_sec} {hint}")
    if role == "teacher":
        t_grade = str(user.get("assignedGrade") or "").strip()
        t_sec = str(user.get("assignedSection") or "").strip().upper()
        if (
            (t_grade.upper() != "ALL" or t_sec != "ALL")
            and any(k in hint.lower() for k in ("all classes", "other class", "other section", "whole school"))
        ):
            return _no_store_json({
                "error": f"Access denied. Your account is strictly scoped to {_ai_teacher_scope_label(user)}.",
                "type": "forbidden",
            }, 403)
        if hint_grade or hint_sec:
            chk_g = hint_grade or ("Class 9" if t_grade.upper() == "ALL" else t_grade)
            chk_s = hint_sec or ("A" if t_sec == "ALL" else t_sec)
            access_err = _check_teacher_class_access(user, chk_g, chk_s)
            if access_err:
                return _no_store_json({
                    "error": access_err[0].get("error") or f"Access denied. Limited to {_ai_teacher_scope_label(user)}.",
                    "type": "forbidden",
                }, 403)

    settings = load_settings()
    api_key = _resolve_gemini_api_key(settings)
    if not api_key:
        return _no_store_json({"error": "Gemini Vision API is not configured (missing GEMINI_API_KEY)."}, 503)

    today_ist = _ist_today_str()
    sys_instruction = (
        "You are an intelligent school ERP Vision assistant for Vijaya Bharathi English Medium High School.\n"
        "Inspect BOTH the user's instruction/hint AND the actual image content carefully.\n"
        "Choose the EXACT matching mode from these 5 modes:\n"
        "1. 'verify_students': Use whenever the user asks to check, verify, compare, match, audit, or find differences in names, phone numbers, roll numbers, or student details—OR when the photo shows a student list/contact sheet with names and phone numbers (no attendance ticks or exam marks) and the user did not ask to update.\n"
        "2. 'update_students_scan': Use when the photo contains student names + phone numbers (or student fields) AND the user explicitly asks to update, fill, sync, or fix phone numbers/details from the photo.\n"
        "3. 'attendance': Use ONLY when the image actually contains attendance markings (P/A, Present/Absent, ticks ✓, crosses ✗, or absentee list) OR the user explicitly asks to mark attendance. NEVER invent 'Present'/'Absent' if the image only has names and phone numbers!\n"
        "4. 'marks': Use ONLY when the image actually contains exam marks/scores (e.g. FA-1..4, SA-1..2, subject, scores, AB) OR the user explicitly asks to enter marks.\n"
        "5. 'image_qa': Use for any other photo + question (circulars, fee receipts/slips, notices, counting items, or answering a specific question about the photo).\n\n"
        "Output ONLY a single valid JSON object (no markdown fences) with this schema:\n"
        "{\n"
        '  "mode": "verify_students" | "update_students_scan" | "attendance" | "marks" | "image_qa",\n'
        '  "class_name": "",\n'
        '  "section": "",\n'
        '  "date": "YYYY-MM-DD",\n'
        '  "exam_type": "",\n'
        '  "subject": "",\n'
        '  "max_marks": null,\n'
        '  "answer_text": "",\n'
        '  "answer_columns": [],\n'
        '  "answer_rows": [],\n'
        '  "notes": "",\n'
        '  "rows": [\n'
        '    {"roll_no": "", "admission_no": "", "sheet_name": "", "sheet_phone": "", "value": "", "confidence": "high|medium|low", "note": ""}\n'
        "  ]\n"
        "}\n"
        "Rules:\n"
        "- For verify_students / update_students_scan: put student name in 'sheet_name' and phone number in 'sheet_phone' (and roll/adm if visible).\n"
        "- For attendance: put student name in 'sheet_name' and 'Present' or 'Absent' in 'value'.\n"
        "- For marks: put student name in 'sheet_name' and numeric score (or 'AB') in 'value'.\n"
        "- For image_qa: put a clear, direct answer in 'answer_text' (plus 'answer_columns'/'answer_rows' if tabular).\n"
        "- Mark confidence 'low' if handwriting is smudged, crossed out, or unclear, and explain briefly in 'note'."
    )
    prompt_parts = [f"Today (IST): {today_ist}.", f"Valid classes: {', '.join(VALID_CLASSES)}."]
    if hint:
        prompt_parts.append(f"User instruction: {hint}")
    if raw_class or raw_sec:
        prompt_parts.append(f"Provided class/section: {raw_class} {raw_sec}".strip())
    if raw_exam or raw_subj:
        prompt_parts.append(f"Provided exam/subject: {raw_exam} {raw_subj}".strip())
    if raw_date:
        prompt_parts.append(f"Provided date: {raw_date}")
    prompt_parts.append("Return strict JSON only.")

    try:
        raw_vision, _ = _call_erp_ai_gemini_multimodal(
            api_key,
            sys_instruction,
            "\n".join(prompt_parts),
            image_bytes,
            mime_type,
            max_output_tokens=4096,
        )
    except Exception as e:
        err_reason = _sanitize_error_reason(e, api_key)
        return _no_store_json({"error": f"Could not scan photo: {err_reason}"}, 502)

    vision = _ai_extract_json_object(raw_vision)
    if not isinstance(vision, dict):
        return _no_store_json({
            "type": "clarify",
            "reply": "I couldn't read that photo clearly. Please try a sharper, well-lit photo or add a short instruction.",
            "options": [],
            "highlights": [],
            "columns": [],
            "rows": [],
            "suggested_followups": [],
        })

    extracted_rows = vision.get("rows") if isinstance(vision.get("rows"), list) else []
    answer_text = str(vision.get("answer_text") or "").strip()
    vision_mode = str(vision.get("mode") or "").strip().lower()

    if not extracted_rows and not answer_text:
        return _no_store_json({
            "type": "clarify",
            "reply": "I couldn't detect any student rows or readable content in that photo. Please upload a clearer photo (or add a hint like '10th A Maths FA1' or 'Check names and phone numbers').",
            "options": [],
            "highlights": [],
            "columns": [],
            "rows": [],
            "suggested_followups": [],
        })

    det_grade, det_sec = _ai_extract_grade_section_from_text(
        f"{vision.get('class_name') or ''} {vision.get('section') or ''}"
    )
    if not det_grade and vision.get("class_name"):
        det_grade = _normalize_erp_grade(vision.get("class_name")) or ""
    if not det_sec and vision.get("section"):
        det_sec = _normalize_erp_section(vision.get("section"))

    if role == "teacher":
        t_grade = str(user.get("assignedGrade") or "").strip()
        t_sec = str(user.get("assignedSection") or "").strip().upper()
        if det_grade or det_sec:
            chk_g = det_grade or ("Class 9" if t_grade.upper() == "ALL" else t_grade)
            chk_s = det_sec or ("A" if t_sec == "ALL" else t_sec)
            access_err = _check_teacher_class_access(user, chk_g, chk_s)
            if access_err:
                return _no_store_json({
                    "error": f"Access denied. Scanned photo appears to be for {chk_g} - Section {chk_s}, outside your assigned scope ({_ai_teacher_scope_label(user)}).",
                    "type": "forbidden",
                }, 403)
        eff_grade = hint_grade or det_grade or ("" if t_grade.upper() == "ALL" else t_grade)
        eff_sec = hint_sec or det_sec or ("" if t_sec == "ALL" else t_sec)
    else:
        eff_grade = hint_grade or det_grade
        eff_sec = hint_sec or det_sec

    hint_low = hint.lower()
    has_exam_hint = bool(raw_exam or raw_subj or re.search(r"\b(fa[- ]?[1-4]|sa[- ]?[1-2]|marks?|score|scores|exam)\b", hint_low))
    has_att_hint = bool(re.search(r"\b(attendance|present|absent|roll\s*call|haajaru)\b", hint_low)) and not has_exam_hint
    has_update_hint = bool(re.search(r"\b(update|fill|sync|fix|save|import|set|replace|apply)\b", hint_low)) and bool(re.search(r"\b(phone|phones|mobile|number|numbers|contact|contacts|student|students|details|profile|names?)\b", hint_low))
    has_verify_hint = bool(re.search(r"\b(check|verify|compare|match|audit|whether|properly|mismatch|mismatches|diff|difference|differences|discrepancy|correct|wrong)\b", hint_low)) and not has_exam_hint and not has_att_hint

    rows_have_phones = any(
        len(re.sub(r"\D", "", str(r.get("sheet_phone") or r.get("phone") or (r.get("value") if re.search(r"\d{7,}", str(r.get("value") or "")) else "") or ""))) >= 7
        for r in extracted_rows if isinstance(r, dict)
    )
    rows_have_att_marks = any(
        str(r.get("value") or "").strip().lower() in ("p", "a", "ab", "present", "absent", "tick", "✓", "✔", "x", "✗", "✘")
        for r in extracted_rows if isinstance(r, dict)
    )
    rows_have_numeric_scores = any(
        re.fullmatch(r"\s*(?:\d{1,3}(?:\.\d+)?|ab|absent)\s*", str(r.get("value") or ""), re.IGNORECASE)
        for r in extracted_rows if isinstance(r, dict)
    )

    if has_update_hint and not has_exam_hint and not has_att_hint:
        mode = "update_students_scan"
    elif has_verify_hint:
        mode = "verify_students"
    elif has_exam_hint:
        mode = "marks"
    elif has_att_hint:
        mode = "attendance"
    elif vision_mode == "image_qa" or (not extracted_rows and answer_text):
        mode = "image_qa"
    elif vision_mode == "update_students_scan":
        mode = "update_students_scan"
    elif vision_mode in ("verify_students", "roster_check", "verify") or (rows_have_phones and not rows_have_att_marks and "mark" not in vision_mode):
        mode = "verify_students"
    elif vision_mode == "marks" or (rows_have_numeric_scores and not rows_have_att_marks and not rows_have_phones):
        mode = "marks"
    elif vision_mode == "attendance" and rows_have_att_marks:
        mode = "attendance"
    elif answer_text:
        mode = "image_qa"
    else:
        mode = "verify_students"

    if mode == "update_students_scan" and role != "principal":
        return _no_store_json({
            "error": "Access denied. Only the Principal can update student profiles or phone numbers.",
            "type": "forbidden",
        }, 403)

    # Mode E: General Photo Q&A
    if mode == "image_qa":
        ans_cols = [str(c) for c in (vision.get("answer_columns") or [])] if isinstance(vision.get("answer_columns"), list) else []
        ans_rows = [
            [str(cell) for cell in r]
            for r in (vision.get("answer_rows") or [])
            if isinstance(r, list)
        ][:60] if isinstance(vision.get("answer_rows"), list) else []
        highlights = []
        if eff_grade:
            highlights.append({"label": "DETECTED CLASS", "value": f"{eff_grade}{f' - Sec {eff_sec}' if eff_sec else ''}"})
        if extracted_rows:
            highlights.append({"label": "ROWS DETECTED", "value": str(len(extracted_rows))})
        return _no_store_json({
            "type": "answer",
            "reply": answer_text or str(vision.get("notes") or "Here is what I found in the photo."),
            "highlights": highlights,
            "columns": ans_cols if ans_rows else [],
            "rows": ans_rows if ans_cols else [],
            "suggested_followups": ["Today's attendance", "List all notices"] if role == "principal" else ["Today's attendance"],
        })

    all_students = _sort_erp_students([
        _ai_normalize_student_dict(s)
        for s in _load_erp_collection("erp_students", ERP_STUDENTS_TMP_FILE)
    ])
    permitted_students = [
        s for s in all_students
        if s.get("status", "Active") == "Active"
        and (role != "teacher" or not _check_teacher_class_access(user, s.get("grade"), s.get("section")))
    ]
    scoped_students = [
        s for s in permitted_students
        if (not eff_grade or s.get("grade") == eff_grade)
        and (not eff_sec or str(s.get("section") or "A").upper() == eff_sec)
    ]
    if not scoped_students and eff_grade:
        scoped_students = [s for s in permitted_students if s.get("grade") == eff_grade]
    if not scoped_students:
        scoped_students = permitted_students

    # Mode A & B: Student List Verification (Read-Only) OR Student Phone/Profile Update Preview
    if mode in ("verify_students", "update_students_scan"):
        phone_index = {}
        for s in scoped_students:
            p10 = _normalize_phone_digits(_stu_phone(s))
            if len(p10) == 10:
                phone_index.setdefault(p10, []).append(s)

        exact_cnt = 0
        mismatch_cnt = 0
        missing_in_db_cnt = 0
        missing_phone_db_cnt = 0
        mismatch_callouts = []
        missing_phone_callouts = []
        verify_table_rows = []
        update_preview_rows = []
        matched_pairs_counter = {}

        for idx, raw_row in enumerate(extracted_rows[:100]):
            if not isinstance(raw_row, dict):
                continue
            roll_raw = re.sub(r"^\D+", "", str(raw_row.get("roll_no") or "").strip()) or str(raw_row.get("roll_no") or "").strip()
            adm_raw = str(raw_row.get("admission_no") or "").strip().upper()
            sheet_name = str(raw_row.get("sheet_name") or raw_row.get("raw_name") or raw_row.get("name") or "").strip()
            sheet_phone_raw = str(
                raw_row.get("sheet_phone")
                or raw_row.get("phone")
                or (raw_row.get("value") if re.search(r"\d{7,}", str(raw_row.get("value") or "")) else "")
                or ""
            ).strip()
            sheet_phone_10 = _normalize_phone_digits(sheet_phone_raw)
            conf = str(raw_row.get("confidence") or "high").strip().lower()
            if conf not in ("high", "medium", "low"):
                conf = "medium"
            note = str(raw_row.get("note") or "").strip()

            matched_stu = None
            matched_by_phone = False

            if adm_raw:
                adm_res = find_matching_students(scoped_students, admission_no=adm_raw)
                if len(adm_res["matches"]) == 1:
                    matched_stu = adm_res["matches"][0]

            if matched_stu is None and len(re.sub(r"[^A-Za-z]", "", sheet_name)) >= 2:
                name_res = find_matching_students(scoped_students, query=sheet_name)
                if len(name_res["matches"]) == 1:
                    matched_stu = name_res["matches"][0]
                elif len(name_res["matches"]) > 1:
                    if roll_raw.isdigit():
                        clean_r = roll_raw.lstrip("0") or "0"
                        narrowed = [s for s in name_res["matches"] if (str(s.get("rollNo") or "").strip().lstrip("0") or "0") == clean_r]
                        if len(narrowed) == 1:
                            matched_stu = narrowed[0]
                    if matched_stu is None and len(sheet_phone_10) == 10:
                        narrowed_p = [s for s in name_res["matches"] if _normalize_phone_digits(_stu_phone(s)) == sheet_phone_10]
                        if len(narrowed_p) == 1:
                            matched_stu = narrowed_p[0]
                    if matched_stu is None:
                        matched_stu = name_res["matches"][0]
                        conf = "low"
                        note = note or "Multiple candidates matched; verify selection"

            if matched_stu is None and len(sheet_phone_10) == 10:
                p_cands = phone_index.get(sheet_phone_10, [])
                if len(p_cands) == 1:
                    matched_stu = p_cands[0]
                    matched_by_phone = True

            if matched_stu is None and roll_raw.isdigit() and eff_grade and eff_sec:
                roll_res = find_matching_students(scoped_students, roll_no=roll_raw)
                if len(roll_res["matches"]) == 1:
                    matched_stu = roll_res["matches"][0]

            if matched_stu is not None:
                pk = (_stu_grade(matched_stu), _stu_section(matched_stu))
                matched_pairs_counter[pk] = matched_pairs_counter.get(pk, 0) + 1

            db_name = _stu_name(matched_stu) if matched_stu else ""
            db_phone_raw = _stu_phone(matched_stu) if matched_stu else ""
            db_phone_10 = _normalize_phone_digits(db_phone_raw)
            roll_disp = (_stu_roll(matched_stu) if matched_stu else roll_raw) or "—"

            name_sim = 0.0
            if matched_stu and sheet_name and db_name:
                qf = _ai_name_forms(sheet_name)
                sf = _ai_name_forms(db_name)
                name_sim = max(
                    difflib.SequenceMatcher(None, qf["clean"], sf["clean"]).ratio() if qf["clean"] and sf["clean"] else 0.0,
                    difflib.SequenceMatcher(None, qf["no_init_compact"], sf["no_init_compact"]).ratio() if qf["no_init_compact"] and sf["no_init_compact"] else 0.0,
                    difflib.SequenceMatcher(None, qf["phon_noinit_compact"], sf["phon_noinit_compact"]).ratio() if qf["phon_noinit_compact"] and sf["phon_noinit_compact"] else 0.0,
                )

            phone_differs = bool(matched_stu and len(sheet_phone_10) >= 10 and sheet_phone_10 != db_phone_10)

            if matched_stu is None:
                status_str = "✗ Not Found"
                missing_in_db_cnt += 1
            elif matched_by_phone and sheet_name and name_sim < 0.72:
                status_str = "⚠ Name Spelling Diff"
                mismatch_cnt += 1
                mismatch_callouts.append(f"Roll {roll_disp} ({sheet_name} vs {db_name})")
            elif sheet_phone_10:
                if not db_phone_10:
                    status_str = "⚠ DB Phone Empty"
                    missing_phone_db_cnt += 1
                    missing_phone_callouts.append(f"Roll {roll_disp} ({db_name})")
                elif sheet_phone_10 != db_phone_10:
                    status_str = "⚠ Phone Mismatch"
                    mismatch_cnt += 1
                    mismatch_callouts.append(f"Roll {roll_disp} ({db_name})")
                elif sheet_name and name_sim < 0.85:
                    status_str = "⚠ Name Spelling Diff"
                    mismatch_cnt += 1
                    mismatch_callouts.append(f"Roll {roll_disp} ({sheet_name} vs {db_name})")
                else:
                    status_str = "✓ Match"
                    exact_cnt += 1
            else:
                if not db_phone_10:
                    missing_phone_db_cnt += 1
                    missing_phone_callouts.append(f"Roll {roll_disp} ({db_name})")
                if not sheet_name or name_sim >= 0.85:
                    status_str = "✓ Match" if db_phone_10 else "⚠ DB Phone Empty"
                    if db_phone_10:
                        exact_cnt += 1
                else:
                    status_str = "⚠ Name Spelling Diff"
                    mismatch_cnt += 1
                    mismatch_callouts.append(f"Roll {roll_disp} ({sheet_name} vs {db_name})")

            verify_table_rows.append([
                roll_disp,
                db_name or "—",
                sheet_name or "—",
                db_phone_raw or "— (Empty)",
                sheet_phone_raw or "—",
                status_str,
            ])

            row_needs_review = (matched_stu is None) or (conf != "high") or (len(sheet_phone_10) < 10)
            update_preview_rows.append({
                "rowId": f"scan_row_{idx}",
                "rollNo": roll_disp,
                "rawName": sheet_name or f"Roll {roll_raw or idx + 1}",
                "admissionNo": _stu_adm(matched_stu) if matched_stu else "",
                "studentName": db_name,
                "grade": _stu_grade(matched_stu) if matched_stu else eff_grade,
                "section": _stu_section(matched_stu) if matched_stu else eff_sec,
                "matched": matched_stu is not None,
                "field": "phone",
                "beforeValue": db_phone_raw or "— (Empty)",
                "value": sheet_phone_10 or sheet_phone_raw,
                "absent": False,
                "confidence": conf,
                "needsReview": row_needs_review,
                "note": note or ("" if matched_stu else "Student not matched — select from roster"),
                "included": bool(matched_stu and (phone_differs or mode == "update_students_scan")),
            })

        if (not eff_grade or not eff_sec) and matched_pairs_counter:
            dom_pair = max(matched_pairs_counter.items(), key=lambda kv: kv[1])[0]
            if not eff_grade:
                eff_grade = dom_pair[0]
            if not eff_sec:
                eff_sec = dom_pair[1]

        roster_pool = [
            s for s in permitted_students
            if (not eff_grade or _stu_grade(s) == eff_grade)
            and (not eff_sec or _stu_section(s) == eff_sec)
        ] or scoped_students
        roster_options = [
            {
                "admissionNo": _stu_adm(s),
                "rollNo": _stu_roll(s) or "—",
                "studentName": _stu_name(s),
                "grade": _stu_grade(s),
                "section": _stu_section(s),
            }
            for s in roster_pool[:120]
        ]

        scope_desc = f"{eff_grade or 'All Classes'}{f' - Sec {eff_sec}' if eff_sec else ''}"

        if mode == "update_students_scan":
            matched_upd_cnt = sum(1 for r in update_preview_rows if r["matched"] and r["included"])
            low_conf_cnt = sum(1 for r in update_preview_rows if r["needsReview"] and r["included"])
            return _no_store_json({
                "type": "scan_preview",
                "reply": (
                    f"Ready to update phone numbers from photo for {scope_desc}: "
                    f"{matched_upd_cnt} student record(s) selected"
                    + (f" ({low_conf_cnt} highlighted for quick review)." if low_conf_cnt else ".")
                ),
                "action_id": f"scan_{uuid.uuid4().hex[:10]}",
                "mode": "update_students_scan",
                "action_type": "update_students",
                "grade": eff_grade,
                "section": eff_sec,
                "date": today_ist,
                "examName": "",
                "subject": "",
                "maxMarks": 0,
                "matchedCount": matched_upd_cnt,
                "totalRows": len(update_preview_rows),
                "lowConfidenceCount": low_conf_cnt,
                "rosterOptions": roster_options,
                "rows": update_preview_rows,
                "notes": str(vision.get("notes") or "").strip(),
            })

        # verify_students (Read-Only Answer Card)
        summary_bits = [f"{exact_cnt} exact match(es)"]
        if mismatch_cnt:
            summary_bits.append(f"{mismatch_cnt} mismatch(es): {', '.join(mismatch_callouts[:5])}")
        if missing_phone_db_cnt:
            summary_bits.append(f"{missing_phone_db_cnt} missing phone in DB: {', '.join(missing_phone_callouts[:5])}")
        if missing_in_db_cnt:
            summary_bits.append(f"{missing_in_db_cnt} not found in ERP")

        verify_reply = f"Checked {len(verify_table_rows)} row(s) for {scope_desc}: " + "; ".join(summary_bits) + "."

        phone_sync_preview = None
        if role == "principal" and any(r["matched"] and r["included"] for r in update_preview_rows):
            sync_only_rows = [
                {**r, "included": True}
                for r in update_preview_rows
                if r["included"] or not r["matched"]
            ]
            matched_sync_cnt = sum(1 for r in sync_only_rows if r["matched"])
            low_sync_cnt = sum(1 for r in sync_only_rows if r["needsReview"])
            phone_sync_preview = {
                "type": "scan_preview",
                "reply": f"Editable preview to sync {matched_sync_cnt} mismatched/missing phone number(s) for {scope_desc}:",
                "action_id": f"scan_{uuid.uuid4().hex[:10]}",
                "mode": "update_students_scan",
                "action_type": "update_students",
                "grade": eff_grade,
                "section": eff_sec,
                "date": today_ist,
                "examName": "",
                "subject": "",
                "maxMarks": 0,
                "matchedCount": matched_sync_cnt,
                "totalRows": len(sync_only_rows),
                "lowConfidenceCount": low_sync_cnt,
                "rosterOptions": roster_options,
                "rows": sync_only_rows,
                "notes": "",
            }

        return _no_store_json({
            "type": "answer",
            "reply": verify_reply,
            "highlights": [
                {"label": "SCANNED ROWS", "value": str(len(verify_table_rows))},
                {"label": "EXACT MATCH", "value": str(exact_cnt)},
                {"label": "MISMATCHES", "value": str(mismatch_cnt)},
                {"label": "MISSING IN DB", "value": str(missing_in_db_cnt)},
                {"label": "MISSING PHONE", "value": str(missing_phone_db_cnt)},
            ],
            "columns": ["ROLL", "DB STUDENT", "SHEET NAME", "DB PHONE", "SHEET PHONE", "STATUS"],
            "rows": verify_table_rows,
            "suggested_followups": (
                ["Students without phone numbers", "Class-wise student count"]
                if role == "principal"
                else ["Today's attendance", "Students in my class"]
            ),
            **({"phone_sync_preview": phone_sync_preview} if phone_sync_preview else {}),
        })

    # Mode C & D: Attendance or Marks Register Scan
    date_candidates = _ai_parse_date_range(hint, default_date="") if hint else []
    eff_date = (
        _normalize_attendance_date(raw_date)
        or (date_candidates[0] if date_candidates and hint and any(w in hint_low for w in ("yesterday", "ninna", "tomorrow", "repu", "202", "dec", "jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov")) else "")
        or _normalize_attendance_date(vision.get("date"))
        or today_ist
    )

    exam_src = f"{raw_exam} {hint} {vision.get('exam_type') or ''}"
    exam_m = re.search(r"\b(FA[- ]?[1-4]|SA[- ]?[1-2])\b", exam_src, re.IGNORECASE)
    if exam_m:
        tok = exam_m.group(1).upper().replace(" ", "")
        if "-" not in tok:
            tok = f"{tok[:2]}-{tok[2:]}"
        eff_exam = _canonical_exam_name(tok) or "FA-1"
    else:
        eff_exam = _canonical_exam_name(raw_exam or vision.get("exam_type") or "FA-1") or "FA-1"

    eff_subject = (
        _parse_scan_subject_from_text(raw_subj)
        or _parse_scan_subject_from_text(hint)
        or _parse_scan_subject_from_text(vision.get("subject"))
        or _canonical_subject_name(vision.get("subject") or "Mathematics")
        or "Mathematics"
    )

    preview_rows = []
    matched_pairs_counter = {}

    for idx, raw_row in enumerate(extracted_rows[:80]):
        if not isinstance(raw_row, dict):
            continue
        roll_raw = re.sub(r"^\D+", "", str(raw_row.get("roll_no") or "").strip()) or str(raw_row.get("roll_no") or "").strip()
        raw_name = str(raw_row.get("sheet_name") or raw_row.get("raw_name") or raw_row.get("name") or "").strip()
        raw_val = str(raw_row.get("value") or "").strip()
        conf = str(raw_row.get("confidence") or "high").strip().lower()
        if conf not in ("high", "medium", "low"):
            conf = "medium"
        note = str(raw_row.get("note") or "").strip()

        matched_stu = None
        name_res = find_matching_students(scoped_students, query=raw_name) if len(re.sub(r"[^A-Za-z]", "", raw_name)) >= 2 else {"matches": [], "top_score": 0.0}
        roll_res = find_matching_students(scoped_students, roll_no=roll_raw) if roll_raw.isdigit() else {"matches": [], "top_score": 0.0}

        if len(name_res["matches"]) == 1:
            matched_stu = name_res["matches"][0]
            if len(roll_res["matches"]) == 1 and _stu_adm(roll_res["matches"][0]) != _stu_adm(matched_stu):
                if name_res["top_score"] < 0.85 and eff_grade and eff_sec:
                    matched_stu = roll_res["matches"][0]
                if conf == "high":
                    conf = "medium"
                note = note or f"Roll #{roll_raw} differs from roster Roll #{_stu_roll(matched_stu)}"
        elif len(name_res["matches"]) > 1:
            if roll_raw.isdigit():
                clean_r = roll_raw.lstrip("0") or "0"
                narrowed = [s for s in name_res["matches"] if (str(s.get("rollNo") or "").strip().lstrip("0") or "0") == clean_r]
                if len(narrowed) == 1:
                    matched_stu = narrowed[0]
            if matched_stu is None:
                matched_stu = name_res["matches"][0]
                conf = "low"
                note = note or "Multiple students matched; verify selection"
        elif len(roll_res["matches"]) == 1:
            matched_stu = roll_res["matches"][0]
            if raw_name and difflib.SequenceMatcher(None, raw_name.lower(), _stu_name(matched_stu).lower()).ratio() < 0.5:
                conf = "low"
                note = note or f"Matched by Roll #{roll_raw}; verify name '{raw_name}'"
            elif conf == "high":
                conf = "medium"
                note = note or f"Matched by Roll #{roll_raw}"

        if matched_stu is not None:
            pair_k = (_stu_grade(matched_stu), _stu_section(matched_stu))
            matched_pairs_counter[pair_k] = matched_pairs_counter.get(pair_k, 0) + 1

        # Normalize & validate value
        stu_g = _stu_grade(matched_stu) if matched_stu else (eff_grade or "Class 10")
        stu_s = _stu_section(matched_stu) if matched_stu else (eff_sec or "A")
        is_absent = False
        norm_val = raw_val
        val_err = ""

        if mode == "attendance":
            rv_low = raw_val.lower()
            if rv_low in ("p", "present", "tick", "✓", "✔", "1", "yes", "pr"):
                norm_val = "Present"
            elif rv_low in ("a", "ab", "absent", "x", "✗", "✘", "0", "no", "abs"):
                norm_val = "Absent"
            else:
                norm_val = "Present"
                conf = "low"
                val_err = f"Unclear attendance mark '{raw_val or 'blank'}'"
        else:
            rv_low = raw_val.lower()
            scheme = _get_subject_scheme(eff_exam, stu_g, stu_s, eff_subject)
            max_allowed = scheme["totalMax"] if scheme.get("eligible") else (25.0 if eff_exam.startswith("FA") else 100.0)
            if rv_low in ("ab", "absent", "a"):
                is_absent = True
                norm_val = "AB"
            else:
                num_m = re.search(r"-?\d+(?:\.\d+)?", raw_val)
                if not num_m:
                    norm_val = ""
                    conf = "low"
                    val_err = f"Unreadable mark '{raw_val or 'blank'}'"
                else:
                    num_val = round(float(num_m.group(0)), 1)
                    norm_val = str(int(num_val) if num_val.is_integer() else num_val)
                    range_err = _validate_mark_range(f"{eff_subject} marks", num_val, max_allowed)
                    if range_err:
                        conf = "low"
                        val_err = range_err
                    elif not scheme.get("eligible"):
                        conf = "low"
                        val_err = scheme.get("error") or "Subject not eligible for this class/section"

        final_note = " • ".join(p for p in (val_err, note) if p)
        needs_review = (matched_stu is None) or (conf != "high") or bool(val_err)
        preview_rows.append({
            "rowId": f"scan_row_{idx}",
            "rollNo": (_stu_roll(matched_stu) if matched_stu else roll_raw) or "—",
            "rawName": raw_name or f"Roll {roll_raw or idx + 1}",
            "admissionNo": _stu_adm(matched_stu) if matched_stu else "",
            "studentName": _stu_name(matched_stu) if matched_stu else "",
            "grade": _stu_grade(matched_stu) if matched_stu else eff_grade,
            "section": _stu_section(matched_stu) if matched_stu else eff_sec,
            "matched": matched_stu is not None,
            "value": norm_val,
            "absent": is_absent,
            "confidence": conf,
            "needsReview": needs_review,
            "note": final_note,
            "included": True,
        })

    # If grade/section wasn't explicit, infer dominant pair from matched rows
    if (not eff_grade or not eff_sec) and matched_pairs_counter:
        dom_pair = max(matched_pairs_counter.items(), key=lambda kv: kv[1])[0]
        if not eff_grade:
            eff_grade = dom_pair[0]
        if not eff_sec:
            eff_sec = dom_pair[1]

    holiday_warning = ""
    if mode == "attendance" and eff_grade and eff_sec:
        all_attendance = _load_erp_collection("erp_attendance", ERP_ATTENDANCE_TMP_FILE)
        day_info = _resolve_date_day_status(all_attendance, eff_grade, eff_sec, eff_date)
        if day_info["isHoliday"]:
            holiday_warning = (
                f"Note: {eff_date} is currently marked as a Holiday ({day_info['holidayReason'] or 'Holiday'}). "
                "Confirming will overwrite it as a Working Day."
            )

    roster_pool = [
        s for s in permitted_students
        if (not eff_grade or _stu_grade(s) == eff_grade)
        and (not eff_sec or _stu_section(s) == eff_sec)
    ] or scoped_students

    roster_options = [
        {
            "admissionNo": _stu_adm(s),
            "rollNo": _stu_roll(s) or "—",
            "studentName": _stu_name(s),
            "grade": _stu_grade(s),
            "section": _stu_section(s),
        }
        for s in roster_pool[:120]
    ]

    scheme_summary = _get_subject_scheme(eff_exam, eff_grade or "Class 10", eff_sec or "A", eff_subject)
    max_marks_val = (
        scheme_summary["totalMax"]
        if scheme_summary.get("eligible")
        else float(vision.get("max_marks") or (25.0 if eff_exam.startswith("FA") else 100.0))
    )
    matched_count = sum(1 for r in preview_rows if r["matched"])
    low_conf_count = sum(1 for r in preview_rows if r["needsReview"])
    scope_desc = f"{eff_grade or 'Detected Class'}{f' - Sec {eff_sec}' if eff_sec else ''}"

    reply_msg = (
        f"Scanned {'Attendance Register' if mode == 'attendance' else f'{eff_exam} {eff_subject} Marks Register'} for {scope_desc}: "
        f"matched {matched_count}/{len(preview_rows)} row(s)"
        + (f" ({low_conf_count} highlighted for quick review)." if low_conf_count else ".")
    )
    if holiday_warning:
        reply_msg = f"⚠️ {holiday_warning} {reply_msg}"

    return _no_store_json({
        "type": "scan_preview",
        "reply": reply_msg,
        "action_id": f"scan_{uuid.uuid4().hex[:10]}",
        "mode": mode,
        "action_type": "mark_attendance" if mode == "attendance" else "update_marks",
        "grade": eff_grade,
        "section": eff_sec,
        "date": eff_date,
        "examName": eff_exam,
        "subject": eff_subject,
        "maxMarks": int(max_marks_val) if float(max_marks_val).is_integer() else max_marks_val,
        "matchedCount": matched_count,
        "totalRows": len(preview_rows),
        "lowConfidenceCount": low_conf_count,
        "rosterOptions": roster_options,
        "rows": preview_rows,
        "notes": str(vision.get("notes") or "").strip(),
        **({"holidayWarning": holiday_warning} if holiday_warning else {}),
    })


@app.route("/api/erp/ai-assistant/voice", methods=["POST"])
def erp_ai_assistant_voice_route():
    user = verify_erp_token()
    if not user:
        return _no_store_json({"error": "Unauthorized. Please log in to the ERP."}, 401)

    role = user.get("role")
    if role not in ("principal", "teacher"):
        return _no_store_json({"error": "Forbidden. Voice AI Assistant is restricted to Principal and Class Teachers."}, 403)

    if role == "teacher" and (not str(user.get("assignedGrade") or "").strip() or not str(user.get("assignedSection") or "").strip()):
        return _no_store_json({"error": "No class/section scope assigned to your teacher account. Contact Principal."}, 403)

    _ensure_erp_seeded()
    audio_bytes, mime_type, meta = _extract_uploaded_media_payload(
        ("audio", "file", "voice"),
        ("audioBase64", "audio_base64", "audio"),
        "audio/webm",
    )
    if not audio_bytes:
        return _no_store_json({"error": "Audio recording is empty. Please speak and try again."}, 400)
    if len(audio_bytes) > 5 * 1024 * 1024:
        return _no_store_json({"error": "Audio clip is too large (max 5 MB)."}, 413)

    history_raw = meta.get("history")
    if isinstance(history_raw, str):
        try:
            history = json.loads(history_raw)
        except Exception:
            history = []
    elif isinstance(history_raw, list):
        history = history_raw
    else:
        history = []

    settings = load_settings()
    api_key = _resolve_gemini_api_key(settings)
    if not api_key:
        return _no_store_json({"error": "Gemini Voice API is not configured (missing GEMINI_API_KEY)."}, 503)

    sys_instruction = (
        "You are an accurate speech-to-command transcriber for Vijaya Bharathi English Medium High School ERP.\n"
        "The speaker may speak in English, Telugu (తెలుగు), or Tenglish (mixed Telugu-English).\n"
        "Transcribe and normalize the speech into ONE clear, concise English/Tenglish ERP command or question.\n"
        "Preserve Indian student names, Admission IDs (VBHS-...), class & section names (e.g., 'Class 10 A', '10th C', '10th D'), "
        "exam names (FA-1..FA-4, SA-1..SA-2), subjects, fee amounts in digits (e.g. 40000), and marks accurately.\n"
        'Output ONLY valid JSON: {"transcript": "..."}'
    )
    try:
        raw_voice, _ = _call_erp_ai_gemini_multimodal(
            api_key,
            sys_instruction,
            "Transcribe this school ERP voice command into strict JSON {\"transcript\": \"...\"}.",
            audio_bytes,
            mime_type,
            max_output_tokens=512,
        )
    except Exception as e:
        err_reason = _sanitize_error_reason(e, api_key)
        return _no_store_json({"error": f"Could not process voice recording: {err_reason}"}, 502)

    parsed_voice = _ai_extract_json_object(raw_voice)
    if isinstance(parsed_voice, dict) and str(parsed_voice.get("transcript") or "").strip():
        transcript = str(parsed_voice.get("transcript") or "").strip()
    else:
        transcript = re.sub(r"^\s*```(?:json)?|```\s*$", "", raw_voice, flags=re.IGNORECASE).strip().strip('"')

    if not transcript:
        return _no_store_json({
            "transcript": "",
            "type": "clarify",
            "reply": "I couldn't hear a clear command in that recording. Please speak clearly and try again.",
            "options": [],
            "highlights": [],
            "columns": [],
            "rows": [],
            "suggested_followups": [],
        })

    core_resp = _run_erp_ai_assistant_core(user, transcript, history)
    try:
        resp_body = json.loads(core_resp.get_data(as_text=True) or "{}")
    except Exception:
        resp_body = {"reply": "Processed voice command."}
    if not isinstance(resp_body, dict):
        resp_body = {"reply": str(resp_body)}
    resp_body["transcript"] = transcript
    return _no_store_json(resp_body, core_resp.status_code)


@app.route("/api/erp/ai-assistant/confirm", methods=["POST"])
def erp_ai_assistant_confirm_route():
    user = verify_erp_token()
    if not user:
        return _no_store_json({"error": "Unauthorized. Please log in to the ERP."}, 401)

    role = user.get("role")
    if role not in ("principal", "teacher"):
        return _no_store_json({"error": "Forbidden. AI Assistant is restricted to Principal and Class Teachers."}, 403)

    if role == "teacher" and (not str(user.get("assignedGrade") or "").strip() or not str(user.get("assignedSection") or "").strip()):
        return _no_store_json({"error": "No class/section scope assigned to your teacher account. Contact Principal."}, 403)

    _ensure_erp_seeded()
    data = request.get_json(silent=True) or {}
    action_type = str(data.get("action_type") or "").strip().lower()
    payload = data.get("payload") if isinstance(data.get("payload"), dict) else {}
    action_id = str(data.get("action_id") or "").strip()
    raw_source = str(data.get("source") or payload.get("source") or "").strip().lower()
    audit_source = "ai_scan" if raw_source == "ai_scan" else "ai_assistant"

    if not action_type:
        return _no_store_json({"error": "action_type is required."}, 400)

    # Re-verify Principal vs Teacher permissions strictly on server
    if role == "teacher" and action_type not in _AI_TEACHER_ALLOWED_WRITE_ACTIONS:
        return _no_store_json({
            "error": f"Forbidden. Only the Principal can execute '{action_type}'.",
        }, 403)

    now_iso = datetime.datetime.now(datetime.timezone.utc).isoformat().replace("+00:00", "Z")

    # 1a. Execute manage_holidays (add OR remove holiday across date(s) and pair(s) in 400-doc Firestore batches)
    if action_type == "manage_holidays":
        mode = str(payload.get("mode") or "mark_holidays").strip().lower()
        dates_in = payload.get("dates") if isinstance(payload.get("dates"), list) else []
        pairs_in = payload.get("pairs") if isinstance(payload.get("pairs"), list) else []
        clean_dates = [d for d in (_normalize_attendance_date(x) for x in dates_in) if d]
        if not clean_dates or not pairs_in:
            return _no_store_json({"error": "dates and pairs are required."}, 400)

        apply_all = bool(payload.get("applyAllClasses"))
        if apply_all and role != "principal":
            return _no_store_json({"error": "Only Principal can manage school-wide holidays."}, 403)

        existing_attendance = _load_erp_collection("erp_attendance", ERP_ATTENDANCE_TMP_FILE)
        doc_ids_to_del = []
        docs_to_save = {}
        holiday_reason = str(payload.get("holidayReason") or "").strip() or "School Holiday"

        for raw_p in pairs_in:
            if not isinstance(raw_p, (list, tuple)) or len(raw_p) < 2:
                continue
            g_item, s_item, access_err = _resolve_grade_section_for_user(user, raw_p[0], raw_p[1], default_grade="", default_section="")
            if access_err:
                return _no_store_json(access_err[0], access_err[1])
            if not g_item or not s_item:
                continue
            for dv in clean_dates:
                if role == "teacher":
                    ex_d = _resolve_date_day_status(existing_attendance, g_item, s_item, dv)
                    if ex_d["alreadyMarked"]:
                        return _no_store_json({"error": f"Attendance for {g_item} - Sec {s_item} on {dv} is already locked."}, 403)
                doc_id = _attendance_doc_id(dv, g_item, s_item)
                if mode == "remove_holidays":
                    doc_ids_to_del.append(doc_id)
                else:
                    docs_to_save[doc_id] = {
                        "id": doc_id,
                        "grade": g_item,
                        "section": s_item,
                        "date": dv,
                        "dayType": "holiday",
                        "holidayReason": holiday_reason,
                        "records": {},
                        "markedBy": user.get("username", ""),
                        "markedByName": user.get("name", user.get("username", "")),
                        "updatedAt": now_iso,
                    }

        if mode == "remove_holidays":
            deleted = _batch_delete_erp_docs("erp_attendance", ERP_ATTENDANCE_TMP_FILE, doc_ids_to_del)
            _log_audit_event(
                "HOLIDAY_REMOVE",
                user,
                target=f"{clean_dates[0]}..{clean_dates[-1]}" if len(clean_dates) > 1 else clean_dates[0],
                details={"action_type": "manage_holidays", "mode": "remove_holidays", "affectedCount": len(doc_ids_to_del), "deletedCount": deleted, "actionId": action_id},
                source="ai_assistant",
            )
            return _no_store_json({
                "ok": True,
                "message": f"Removed holiday status across {len(doc_ids_to_del)} roster-day(s).",
                "refresh_targets": ["attendance"],
            })

        _batch_save_erp_docs("erp_attendance", ERP_ATTENDANCE_TMP_FILE, docs_to_save)
        _log_audit_event(
            "HOLIDAY_SAVE",
            user,
            target=f"{clean_dates[0]}..{clean_dates[-1]}" if len(clean_dates) > 1 else clean_dates[0],
            details={"action_type": "manage_holidays", "holidayReason": holiday_reason, "affectedCount": len(docs_to_save), "actionId": action_id},
            source="ai_assistant",
        )
        return _no_store_json({
            "ok": True,
            "message": f"Saved holiday ({holiday_reason}) across {len(docs_to_save)} roster-day(s).",
            "refresh_targets": ["attendance"],
        })

    # 1b. Execute clear_attendance (delete saved attendance docs in 400-doc batches)
    if action_type == "clear_attendance":
        doc_ids = [str(d).strip() for d in (payload.get("docIds") or []) if str(d).strip()]
        if not doc_ids:
            return _no_store_json({"error": "docIds list is required."}, 400)
        all_att = _load_erp_collection("erp_attendance", ERP_ATTENDANCE_TMP_FILE)
        att_by_id = {str(d.get("id") or ""): d for d in all_att}
        for did in doc_ids:
            doc = att_by_id.get(did)
            if doc and role == "teacher":
                access_err = _check_teacher_class_access(user, doc.get("grade"), doc.get("section"))
                if access_err:
                    return _no_store_json(access_err[0], access_err[1])
                return _no_store_json({"error": "Submitted attendance is locked and can only be cleared by the Principal."}, 403)
        deleted = _batch_delete_erp_docs("erp_attendance", ERP_ATTENDANCE_TMP_FILE, doc_ids)
        _log_audit_event(
            "ATTENDANCE_CLEAR",
            user,
            target=f"{len(doc_ids)} roster(s)",
            details={"action_type": "clear_attendance", "affectedCount": deleted, "actionId": action_id},
            source="ai_assistant",
        )
        return _no_store_json({
            "ok": True,
            "message": f"Cleared {len(doc_ids)} saved attendance roster record(s).",
            "refresh_targets": ["attendance"],
        })

    # 1. Execute mark_attendance (supports single-section payload AND multi-section section_updates)
    if action_type == "mark_attendance":
        day_type = str(payload.get("dayType") or "working").strip().lower()
        if day_type not in ("working", "holiday"):
            return _no_store_json({"error": "Invalid dayType."}, 400)
        date_str = _normalize_attendance_date(payload.get("date"))
        if not date_str:
            return _no_store_json({"error": "Valid date (YYYY-MM-DD) is required."}, 400)

        apply_all = bool(payload.get("applyAllClasses"))
        if apply_all and role != "principal":
            return _no_store_json({"error": "Only Principal can apply a holiday to all classes."}, 403)

        try:
            existing_attendance = _load_erp_collection("erp_attendance", ERP_ATTENDANCE_TMP_FILE)
        except RuntimeError as e:
            return _no_store_json({"error": str(e)}, 500)

        if day_type == "holiday":
            grade, section, access_err = _resolve_grade_section_for_user(
                user, payload.get("grade"), payload.get("section"), default_grade="", default_section="A"
            )
            if access_err:
                return _no_store_json(access_err[0], access_err[1])
            if not apply_all and (not grade or not section):
                return _no_store_json({"error": "Valid grade and section are required."}, 400)

            holiday_reason = str(payload.get("holidayReason") or "").strip() or "School Holiday"
            target_pairs = {(grade, section)}
            if apply_all:
                all_students = [_ai_normalize_student_dict(s) for s in _load_erp_collection("erp_students", ERP_STUDENTS_TMP_FILE)]
                for stu in all_students:
                    sg = _stu_grade(stu)
                    ss = _stu_section(stu)
                    if sg and ss:
                        target_pairs.add((sg, ss))
            elif role == "teacher":
                existing_day = _resolve_date_day_status(existing_attendance, grade, section, date_str)
                if existing_day["alreadyMarked"]:
                    return _no_store_json({"error": "Attendance for this date is already submitted and locked. Only the Principal can modify it."}, 403)

            docs_to_save = {}
            for g_item, s_item in target_pairs:
                doc_id = _attendance_doc_id(date_str, g_item, s_item)
                docs_to_save[doc_id] = {
                    "id": doc_id,
                    "grade": g_item,
                    "section": s_item,
                    "date": date_str,
                    "dayType": "holiday",
                    "holidayReason": holiday_reason,
                    "records": {},
                    "markedBy": user.get("username", ""),
                    "markedByName": user.get("name", user.get("username", "")),
                    "updatedAt": now_iso,
                }
            _batch_save_erp_docs("erp_attendance", ERP_ATTENDANCE_TMP_FILE, docs_to_save)
            _clear_erp_draft(user.get("username"), "attendance", f"{grade}__{section}__{date_str}")
            _log_audit_event(
                "HOLIDAY_SAVE",
                user,
                target=f"{grade} - Sec {section} ({date_str})" if not apply_all else f"ALL ({date_str})",
                details={"holidayReason": holiday_reason, "classesUpdated": len(docs_to_save), "actionId": action_id},
                source="ai_assistant",
            )
            return _no_store_json({
                "ok": True,
                "message": f"Holiday ({holiday_reason}) saved for {date_str} ({len(docs_to_save)} section(s) updated).",
                "refresh_targets": ["attendance"],
            })

        section_updates = payload.get("section_updates")
        if not isinstance(section_updates, list) or not section_updates:
            section_updates = [{
                "grade": payload.get("grade"),
                "section": payload.get("section"),
                "date": date_str,
                "records": payload.get("records"),
            }]

        all_students = [_ai_normalize_student_dict(s) for s in _load_erp_collection("erp_students", ERP_STUDENTS_TMP_FILE)]
        students_by_adm = {_normalize_adm(_stu_adm(s)): s for s in all_students if _stu_adm(s)}
        docs_to_save = {}
        all_whatsapp_alerts = []
        total_present = 0
        total_absent = 0
        saved_labels = []

        for sec_item in section_updates:
            if not isinstance(sec_item, dict):
                continue
            item_date = _normalize_attendance_date(sec_item.get("date")) or date_str
            grade, section, access_err = _resolve_grade_section_for_user(
                user, sec_item.get("grade"), sec_item.get("section"), default_grade="", default_section=""
            )
            if access_err:
                return _no_store_json(access_err[0], access_err[1])
            if not grade or not section:
                return _no_store_json({"error": "Valid grade and section are required."}, 400)

            existing_day = _resolve_date_day_status(existing_attendance, grade, section, item_date)
            if role == "teacher" and existing_day["alreadyMarked"]:
                return _no_store_json({"error": f"Attendance for {grade} - Section {section} on {item_date} is already submitted and locked. Only the Principal can modify it."}, 403)

            raw_records = sec_item.get("records")
            if not isinstance(raw_records, dict) or not raw_records:
                return _no_store_json({"error": f"records map is required for {grade} - Section {section}."}, 400)

            normalized_records = {}
            absent_objs = []
            for adm_key, raw_st in raw_records.items():
                adm_no = _normalize_adm(adm_key)
                if raw_st not in ("Present", "Absent"):
                    return _no_store_json({"error": f"Invalid status '{raw_st}'."}, 400)
                stu = students_by_adm.get(adm_no)
                if not stu:
                    return _no_store_json({"error": f"Student {adm_no} not found."}, 404)
                scope_err = _verify_student_class_scope(user, stu, grade, section)
                if scope_err:
                    return _no_store_json(scope_err[0], scope_err[1])
                canon_adm = _stu_adm(stu)
                normalized_records[canon_adm] = raw_st
                if raw_st == "Absent":
                    absent_objs.append(stu)

            doc_id = _attendance_doc_id(item_date, grade, section)
            docs_to_save[doc_id] = {
                "id": doc_id,
                "grade": grade,
                "section": section,
                "date": item_date,
                "dayType": "working",
                "holidayReason": "",
                "records": normalized_records,
                "markedBy": user.get("username", ""),
                "markedByName": user.get("name", user.get("username", "")),
                "updatedAt": now_iso,
            }
            _clear_erp_draft(user.get("username"), "attendance", f"{grade}__{section}__{item_date}")

            total_present += sum(1 for v in normalized_records.values() if v == "Present")
            total_absent += sum(1 for v in normalized_records.values() if v == "Absent")
            saved_labels.append(f"{grade} - Sec {section}")
            all_whatsapp_alerts.extend(_ai_build_whatsapp_alerts(absent_objs, grade, section, item_date))

        if not docs_to_save:
            return _no_store_json({"error": "No valid section attendance updates provided."}, 400)

        _batch_save_erp_docs("erp_attendance", ERP_ATTENDANCE_TMP_FILE, docs_to_save)
        target_summary = saved_labels[0] if len(saved_labels) == 1 else f"{len(saved_labels)} sections ({', '.join(saved_labels[:5])})"
        _log_audit_event(
            "ATTENDANCE_SAVE",
            user,
            target=f"{target_summary} ({date_str})",
            details={"sections": saved_labels, "present": total_present, "absent": total_absent, "actionId": action_id},
            source=audit_source,
        )
        return _no_store_json({
            "ok": True,
            "message": f"Saved attendance for {target_summary} ({date_str}): {total_present} Present, {total_absent} Absent.",
            "refresh_targets": ["attendance"],
            "whatsapp_alerts": all_whatsapp_alerts,
        })

    # 2. Execute update_marks
    if action_type == "update_marks":
        entries = payload.get("entries")
        if not isinstance(entries, list) or not entries:
            return _no_store_json({"error": "entries list is required."}, 400)

        all_students = _load_erp_collection("erp_students", ERP_STUDENTS_TMP_FILE)
        all_exams = _load_erp_collection("erp_exams", ERP_EXAMS_TMP_FILE)
        docs_index = {
            (
                str(d.get("examName") or "").strip().lower(),
                d.get("grade"),
                str(d.get("section") or "A").upper(),
                str(d.get("subject") or "").strip().lower(),
            ): d
            for d in all_exams
        }
        docs_to_save = {}
        updated_count = 0

        for item in entries:
            if not isinstance(item, dict):
                continue
            exam_name = _canonical_exam_name(item.get("examName") or payload.get("examName"))
            adm_input = str(item.get("admissionNo") or "").strip()
            raw_subj = str(item.get("subject") or "").strip()
            if not exam_name or not adm_input or not raw_subj:
                return _no_store_json({"error": "Each marks entry requires examName, admissionNo, and subject."}, 400)

            stu = _find_student_by_admission_no(all_students, adm_input)
            if not stu:
                return _no_store_json({"error": f"Student {adm_input} not found."}, 404)
            stu_g = str(stu.get("grade") or "")
            stu_s = str(stu.get("section") or "A").upper()
            scope_err = _verify_student_class_scope(user, stu, stu_g, stu_s)
            if scope_err:
                return _no_store_json(scope_err[0], scope_err[1])

            scheme = _get_subject_scheme(exam_name, stu_g, stu_s, raw_subj)
            if not scheme["eligible"]:
                return _no_store_json({"error": scheme["error"]}, 400)

            absent = bool(item.get("absent"))
            if absent:
                mark_entry = {"examScore": None, "internalScore": None, "score": None, "absent": True}
            elif scheme["hasInternals"]:
                try:
                    ex_v = round(float(item.get("examScore") if item.get("examScore") is not None else 0.0), 1)
                    in_v = round(float(item.get("internalScore") if item.get("internalScore") is not None else 0.0), 1)
                except (TypeError, ValueError):
                    return _no_store_json({"error": "Invalid exam/internal marks."}, 400)
                err1 = _validate_mark_range(f"{scheme['subject']} Exam marks", ex_v, scheme["examMax"])
                err2 = _validate_mark_range(f"{scheme['subject']} Internal marks", in_v, scheme["internalMax"])
                if err1 or err2:
                    return _no_store_json({"error": err1 or err2}, 400)
                mark_entry = {"examScore": ex_v, "internalScore": in_v, "score": round(ex_v + in_v, 1), "absent": False}
            else:
                raw_s = item.get("score") if item.get("score") is not None else item.get("examScore")
                try:
                    tot_v = round(float(raw_s), 1)
                except (TypeError, ValueError):
                    return _no_store_json({"error": "Invalid score."}, 400)
                err = _validate_mark_range(f"{scheme['subject']} marks", tot_v, scheme["totalMax"])
                if err:
                    return _no_store_json({"error": err}, 400)
                mark_entry = {"examScore": tot_v, "internalScore": 0.0, "score": tot_v, "absent": False}

            key = (exam_name.lower(), stu_g, stu_s, scheme["subject"].lower())
            existing_doc = docs_to_save.get(_exam_doc_id(exam_name, stu_g, stu_s, scheme["subject"])) or docs_index.get(key)
            doc_id = (existing_doc or {}).get("id") or _exam_doc_id(exam_name, stu_g, stu_s, scheme["subject"])
            marks_map = dict((existing_doc or {}).get("marks") or {})
            canon_adm = str(stu.get("admissionNo") or adm_input).strip().upper()
            marks_map[canon_adm] = mark_entry
            exam_doc = {
                "id": doc_id,
                "examName": exam_name,
                "grade": stu_g,
                "section": stu_s,
                "subject": scheme["subject"],
                "examMax": scheme["examMax"],
                "internalMax": scheme["internalMax"],
                "maxMarks": scheme["totalMax"],
                "hasInternals": scheme["hasInternals"],
                "marks": marks_map,
                "enteredBy": user.get("username", ""),
                "enteredByName": user.get("name", user.get("username", "")),
                "updatedAt": now_iso,
            }
            docs_to_save[doc_id] = exam_doc
            docs_index[key] = exam_doc
            updated_count += 1

        if not docs_to_save:
            return _no_store_json({"error": "No valid marks entries provided."}, 400)

        _batch_save_erp_docs("erp_exams", ERP_EXAMS_TMP_FILE, docs_to_save)
        _log_audit_event(
            "MARKS_SAVE",
            user,
            target=f"AI Marks Update ({updated_count} entry/entries)",
            details={"action_type": "update_marks", "affectedCount": updated_count, "actionId": action_id},
            source=audit_source,
        )
        return _no_store_json({
            "ok": True,
            "message": f"Updated {updated_count} exam mark entry/entries successfully.",
            "refresh_targets": ["marks"],
        })

    # 2b. Execute clear_marks
    if action_type == "clear_marks":
        exam_name = _canonical_exam_name(payload.get("examName"))
        subj_filter = str(payload.get("subject") or "").strip().lower()
        adm_list = [str(a).strip().upper() for a in (payload.get("admissionNos") or []) if str(a).strip()]
        if not exam_name or not adm_list:
            return _no_store_json({"error": "examName and admissionNos are required."}, 400)
        adm_set = set(adm_list)

        all_students = _load_erp_collection("erp_students", ERP_STUDENTS_TMP_FILE)
        students_by_adm = {_stu_adm(s): s for s in all_students if _stu_adm(s)}
        if role == "teacher":
            for adm_k in adm_set:
                st = students_by_adm.get(adm_k)
                if st:
                    err = _verify_student_class_scope(user, st, st.get("grade"), st.get("section"))
                    if err:
                        return _no_store_json(err[0], err[1])

        all_exams = _load_erp_collection("erp_exams", ERP_EXAMS_TMP_FILE)
        docs_to_save = {}
        docs_to_delete = []
        cleared_entries = 0
        for edoc in all_exams:
            if str(edoc.get("examName") or "").strip().lower() != exam_name.lower():
                continue
            if subj_filter and str(edoc.get("subject") or "").strip().lower() != subj_filter:
                continue
            mmap = dict(edoc.get("marks") or {})
            removed_here = 0
            for k in list(mmap.keys()):
                if str(k).strip().upper() in adm_set:
                    del mmap[k]
                    removed_here += 1
            if removed_here:
                cleared_entries += removed_here
                did = str(edoc.get("id") or _exam_doc_id(exam_name, edoc.get("grade"), edoc.get("section"), edoc.get("subject")))
                if mmap:
                    docs_to_save[did] = {**edoc, "marks": mmap, "updatedAt": now_iso}
                else:
                    docs_to_delete.append(did)

        if docs_to_save:
            _batch_save_erp_docs("erp_exams", ERP_EXAMS_TMP_FILE, docs_to_save)
        if docs_to_delete:
            _batch_delete_erp_docs("erp_exams", ERP_EXAMS_TMP_FILE, docs_to_delete)

        _log_audit_event(
            "MARKS_CLEAR",
            user,
            target=f"{exam_name} ({cleared_entries} entries)",
            details={"action_type": "clear_marks", "affectedCount": cleared_entries, "subject": subj_filter or "all", "actionId": action_id},
            source="ai_assistant",
        )
        return _no_store_json({
            "ok": True,
            "message": f"Cleared {cleared_entries} {exam_name} mark entry/entries successfully.",
            "refresh_targets": ["marks"],
        })

    # 3. Execute post_notice (Principal Only — single OR batch)
    if action_type == "post_notice":
        raw_notices = payload.get("notices") if isinstance(payload.get("notices"), list) else []
        if not raw_notices:
            raw_notices = [{
                "title": payload.get("title"),
                "description": payload.get("description"),
                "category": payload.get("category"),
                "date": payload.get("date"),
            }]
        posted_titles = []
        for item in raw_notices:
            if not isinstance(item, dict):
                continue
            title = str(item.get("title") or "").strip()
            description = str(item.get("description") or "").strip() or title
            category = str(item.get("category") or "CIRCULAR").strip().upper() or "CIRCULAR"
            date_val = _normalize_attendance_date(item.get("date")) or _ist_today_str()
            if not title:
                continue
            new_notice = {
                "id": f"not_{uuid.uuid4().hex[:8]}",
                "category": category,
                "title": title,
                "description": description,
                "content": description,
                "date": date_val,
                "createdAt": now_iso,
            }
            add_notice_record(new_notice)
            posted_titles.append(title)
        if not posted_titles:
            return _no_store_json({"error": "Notice title is required."}, 400)
        _log_audit_event(
            "NOTICE_CREATE",
            user,
            target=f"{len(posted_titles)} notice(s)",
            details={"action_type": "post_notice", "affectedCount": len(posted_titles), "titles": posted_titles, "actionId": action_id},
            source="ai_assistant",
        )
        return _no_store_json({
            "ok": True,
            "message": (
                f"Notice '{posted_titles[0]}' published to the live Website & ERP Notice Board."
                if len(posted_titles) == 1
                else f"Published {len(posted_titles)} notices to the live Website & ERP Notice Board."
            ),
            "refresh_targets": ["notices"],
        })

    # 3b. Execute edit_notice (Principal Only)
    if action_type == "edit_notice":
        notice_id = str(payload.get("noticeId") or "").strip()
        updates = payload.get("updates") if isinstance(payload.get("updates"), dict) else {}
        if not notice_id or not updates:
            return _no_store_json({"error": "noticeId and updates are required."}, 400)
        for comp_k in ("title", "date", "category"):
            if comp_k in updates and not str(updates[comp_k] or "").strip():
                return _no_store_json({"error": f"Notice {comp_k} is compulsory and cannot be left empty."}, 400)
        updated = update_notice_record(notice_id, updates)
        if not updated:
            return _no_store_json({"error": "Notice not found."}, 404)
        _log_audit_event(
            "NOTICE_UPDATE",
            user,
            target=notice_id,
            details={"title": updated.get("title", ""), "updatedFields": list(updates.keys()), "actionId": action_id},
            source="ai_assistant",
        )
        return _no_store_json({
            "ok": True,
            "message": f"Updated notice '{updated.get('title')}' successfully.",
            "refresh_targets": ["notices"],
        })

    # 4. Execute delete_notice (Principal Only — single or multiple IDs)
    if action_type == "delete_notice":
        raw_ids = payload.get("noticeIds") if isinstance(payload.get("noticeIds"), list) else []
        single_id = str(payload.get("noticeId") or "").strip()
        if not raw_ids and single_id:
            raw_ids = [single_id]
        target_ids = [str(nid).strip() for nid in raw_ids if str(nid).strip()]
        if not target_ids:
            return _no_store_json({"error": "noticeId or noticeIds is required."}, 400)

        deleted_count = 0
        for nid in target_ids:
            if delete_notice_record(nid):
                deleted_count += 1
        if deleted_count == 0:
            return _no_store_json({"error": "Notice(s) not found."}, 404)

        _log_audit_event(
            "NOTICE_DELETE",
            user,
            target=",".join(target_ids[:10]),
            details={"deletedCount": deleted_count, "titles": payload.get("titles") or [payload.get("title", "")], "actionId": action_id},
            source="ai_assistant",
        )
        return _no_store_json({
            "ok": True,
            "message": (
                f"Deleted notice '{payload.get('title') or target_ids[0]}'."
                if deleted_count == 1
                else f"Deleted {deleted_count} notices from the Notice Board."
            ),
            "refresh_targets": ["notices"],
        })

    # 4b. Execute delete_all_notices (Principal Only)
    if action_type == "delete_all_notices":
        current_notices = load_notices()
        deleted_titles = []
        for n in current_notices:
            nid = str(n.get("id") or "").strip()
            if nid and delete_notice_record(nid):
                deleted_titles.append(str(n.get("title") or nid))

        _log_audit_event(
            "NOTICE_DELETE_ALL",
            user,
            target="all_notices",
            details={"deletedCount": len(deleted_titles), "titles": deleted_titles[:25], "actionId": action_id},
            source="ai_assistant",
        )
        return _no_store_json({
            "ok": True,
            "message": f"Deleted all {len(deleted_titles)} active notice(s) from the Website & ERP Notice Board.",
            "refresh_targets": ["notices"],
        })

    # 5. Execute update_vacancies (Principal Only — single OR bulk classes)
    if action_type == "update_vacancies":
        track = str(payload.get("track") or "General").strip()
        bulk_classes = payload.get("bulkClasses") if isinstance(payload.get("bulkClasses"), list) else []
        target_classes = [_normalize_erp_grade(c) for c in bulk_classes if _normalize_erp_grade(c) in VALID_CLASSES]
        if not target_classes:
            cls_single = _normalize_erp_grade(payload.get("className"))
            if not cls_single or cls_single not in VALID_CLASSES:
                return _no_store_json({"error": f"Invalid class name: {payload.get('className')}"}, 400)
            target_classes = [cls_single]

        if track.upper() == "IIT":
            try:
                total_iit = int(payload.get("total"))
                if total_iit < 0:
                    raise ValueError
                allocated_iit = (
                    max(0, int(payload["allocated"]))
                    if ("allocated" in payload and payload.get("allocated") is not None)
                    else None
                )
            except (TypeError, ValueError):
                return _no_store_json({"error": "Invalid IIT seat total or allocated count."}, 400)
            with file_lock:
                settings = load_settings()
                iit_map = settings.setdefault("iit_seats", {})
                for cls_n in target_classes:
                    cur_iit = iit_map.setdefault(cls_n, {"total": 10, "allocated": 0})
                    cur_iit["total"] = total_iit
                    if allocated_iit is not None:
                        cur_iit["allocated"] = allocated_iit
                save_settings(settings)
            _log_audit_event(
                "IIT_SEAT_COUNT_UPDATE",
                user,
                target=", ".join(target_classes),
                details={"action_type": "update_vacancies", "affectedCount": len(target_classes), "total": total_iit, "actionId": action_id},
                source="ai_assistant",
            )
            return _no_store_json({
                "ok": True,
                "message": f"Updated IIT Foundation capacity to {total_iit} for {len(target_classes)} class(es).",
                "refresh_targets": ["seats", "settings"],
            })

        try:
            seats_count = int(payload.get("seats"))
            if seats_count < 0:
                raise ValueError
        except (TypeError, ValueError):
            return _no_store_json({"error": "Seats must be a non-negative integer."}, 400)

        status = str(payload.get("status") or "").strip()
        if status not in ("Admissions Open", "Seats Filling Fast", "House Full"):
            status = "House Full" if seats_count == 0 else ("Seats Filling Fast" if seats_count <= 5 else "Admissions Open")

        seats_map = load_seats()
        for cls_n in target_classes:
            seats_map[cls_n] = {"availableSeats": seats_count, "status": status}
        save_seats(seats_map)
        _log_audit_event(
            "SEAT_COUNT_UPDATE",
            user,
            target=", ".join(target_classes),
            details={"action_type": "update_vacancies", "affectedCount": len(target_classes), "availableSeats": seats_count, "status": status, "actionId": action_id},
            source="ai_assistant",
        )
        return _no_store_json({
            "ok": True,
            "message": f"Updated available seats to {seats_count} ({status}) for {', '.join(target_classes)}.",
            "refresh_targets": ["seats"],
        })

    # 6. Execute toggle_admissions (Principal Only)
    if action_type == "toggle_admissions":
        if "admissions_open" not in payload:
            return _no_store_json({"error": "admissions_open boolean is required."}, 400)
        admissions_open = bool(payload.get("admissions_open"))
        with file_lock:
            settings = load_settings()
            settings["admissions_open"] = admissions_open
            if "admissions_closed_message" in payload and str(payload.get("admissions_closed_message") or "").strip():
                settings["admissions_closed_message"] = str(payload["admissions_closed_message"]).strip()
            save_settings(settings)

        _log_audit_event(
            "APP_SETTINGS_UPDATE",
            user,
            target="settings",
            details={"action_type": "toggle_admissions", "affectedCount": 1, "admissions_open": admissions_open, "actionId": action_id},
            source="ai_assistant",
        )
        return _no_store_json({
            "ok": True,
            "message": f"Online Admissions are now {'OPEN' if admissions_open else 'CLOSED'} on the school website.",
            "refresh_targets": ["seats", "settings"],
        })

    # 6b. Execute manage_admissions (Principal Only)
    if action_type == "manage_admissions":
        adm_action = str(payload.get("admissionAction") or "").strip().lower()
        adm_ids = [str(i).strip() for i in (payload.get("admissionIds") or []) if str(i).strip()]
        if not adm_ids:
            return _no_store_json({"error": "admissionIds list is required."}, 400)

        if adm_action == "enroll":
            apps = load_admissions()
            apps_by_id = {str(a.get("id") or ""): a for a in apps}
            existing_list = _load_erp_collection("erp_students", ERP_STUDENTS_TMP_FILE)
            existing_adms = {_stu_adm(s) for s in existing_list}
            to_persist = {}
            for aid in adm_ids:
                adm = apps_by_id.get(aid)
                if not adm:
                    continue
                adm_no = str(adm.get("referenceCode") or adm.get("id") or "").strip().upper()
                grade = _normalize_erp_grade(adm.get("grade"))
                birth_date = _normalize_dob(adm.get("birthDate"))
                if not adm_no or adm_no in existing_adms or not grade or not birth_date:
                    continue
                section = _normalize_erp_section(adm.get("section") or "A")
                rec = {
                    "id": _safe_student_doc_id(adm_no),
                    "admissionNo": adm_no,
                    "rollNo": _next_roll_no(existing_list, grade, section),
                    "studentName": str(adm.get("studentName") or "").strip(),
                    "grade": grade,
                    "section": section,
                    "stream": "IIT" if is_iit_eligible(grade, section) else "",
                    "gender": "Female" if str(adm.get("gender") or "").lower() == "female" else "Male",
                    "guardianName": str(adm.get("guardianName") or "").strip(),
                    "phone": str(adm.get("phone") or "").strip(),
                    "email": str(adm.get("email") or "").strip(),
                    "birthDate": birth_date,
                    "address": str(adm.get("address") or "").strip(),
                    "status": "Active",
                    "createdAt": now_iso,
                    "updatedAt": now_iso,
                }
                existing_list.append(rec)
                existing_adms.add(adm_no)
                to_persist[rec["id"]] = rec
            if to_persist:
                _batch_save_erp_docs("erp_students", ERP_STUDENTS_TMP_FILE, to_persist)
            _log_audit_event(
                "STUDENT_IMPORT",
                user,
                target="sync-admissions",
                details={"action_type": "manage_admissions", "mode": "enroll", "affectedCount": len(to_persist), "actionId": action_id},
                source="ai_assistant",
            )
            return _no_store_json({
                "ok": True,
                "message": f"Enrolled {len(to_persist)} approved admission application(s) into Active ERP Students.",
                "refresh_targets": ["students", "admissions", "seats"],
            })

        updated_cnt = 0
        for aid in adm_ids:
            if adm_action == "delete":
                if delete_admission_record(aid):
                    updated_cnt += 1
            else:
                target_st = "Approved" if adm_action == "approve" else "Re-upload Requested"
                ok, err = update_admission_status_record(aid, target_st)
                if err:
                    return _no_store_json({"error": err}, 400)
                if ok:
                    updated_cnt += 1
        _log_audit_event(
            "ADMISSION_DELETE" if adm_action == "delete" else "ADMISSION_STATUS_UPDATE",
            user,
            target=f"{updated_cnt} admission(s)",
            details={"action_type": "manage_admissions", "admissionAction": adm_action, "affectedCount": updated_cnt, "actionId": action_id},
            source="ai_assistant",
        )
        return _no_store_json({
            "ok": True,
            "message": f"{'Deleted' if adm_action == 'delete' else 'Updated'} {updated_cnt} admission application(s).",
            "refresh_targets": ["admissions", "seats", "students"],
        })

    # 6c. Execute manage_website_settings (Principal Only)
    if action_type == "manage_website_settings":
        sub = str(payload.get("subType") or "").strip().lower()
        if sub == "memories":
            m_act = str(payload.get("memoryAction") or "").strip().lower()
            m_ids = [str(x).strip() for x in (payload.get("memoryIds") or []) if str(x).strip()]
            cnt = 0
            for mid in m_ids:
                if m_act == "delete":
                    if delete_gallery_memory_record(mid):
                        cnt += 1
                elif update_gallery_memory_status_record(mid, m_act):
                    cnt += 1
            _log_audit_event("GALLERY_UPDATE", user, target=f"{cnt} memories", details={"action_type": "manage_website_settings", "subType": "memories", "memoryAction": m_act, "affectedCount": cnt, "actionId": action_id}, source="ai_assistant")
            return _no_store_json({"ok": True, "message": f"Updated {cnt} gallery memory submission(s).", "refresh_targets": ["memories", "admissions"]})

        if sub == "messages":
            msg_ids = [str(x).strip() for x in (payload.get("messageIds") or []) if str(x).strip()]
            cnt = sum(1 for mid in msg_ids if delete_contact_message_record(mid))
            _log_audit_event("MESSAGE_DELETE", user, target=f"{cnt} messages", details={"action_type": "manage_website_settings", "subType": "messages", "affectedCount": cnt, "actionId": action_id}, source="ai_assistant")
            return _no_store_json({"ok": True, "message": f"Deleted {cnt} website contact message(s).", "refresh_targets": ["messages"]})

        key = str(payload.get("key") or "").strip()
        val = payload.get("value")
        if key == "schoolPhone":
            raw_wd = load_website_data()
            try:
                parsed = json.loads(raw_wd) if raw_wd else {}
            except Exception:
                parsed = {}
            if not isinstance(parsed, dict):
                parsed = {}
            contact = parsed.setdefault("contact", {})
            if isinstance(contact, dict):
                contact["phone"] = str(val or "").strip()
            parsed["phone"] = str(val or "").strip()
            save_website_data(json.dumps(parsed, indent=2))
        else:
            with file_lock:
                settings = load_settings()
                if key == "approvePublicGalleryPosts":
                    settings[key] = bool(val)
                elif key == "admissions_closed_message":
                    settings[key] = str(val or "").strip() or DEFAULT_ADMISSIONS_CLOSED_MESSAGE
                save_settings(settings)
        _log_audit_event("APP_SETTINGS_UPDATE", user, target=key, details={"action_type": "manage_website_settings", "key": key, "affectedCount": 1, "actionId": action_id}, source="ai_assistant")
        return _no_store_json({"ok": True, "message": f"Updated website setting '{key}'.", "refresh_targets": ["settings", "seats"]})

    # 7. Execute record_fee_payment (Principal Only — single OR bulk batched via 400-doc chunks)
    if action_type == "record_fee_payment":
        adm_list = [str(x).strip() for x in (payload.get("admissionNos") or []) if str(x).strip()]
        if not adm_list and str(payload.get("admissionNo") or "").strip():
            adm_list = [str(payload.get("admissionNo") or "").strip()]
        if not adm_list:
            return _no_store_json({"error": "admissionNo or admissionNos is required."}, 400)
        try:
            amount = round(float(payload.get("amount") or 0), 2)
            if amount <= 0:
                raise ValueError
        except (TypeError, ValueError):
            return _no_store_json({"error": "Payment amount must be greater than 0."}, 400)

        pay_date = _normalize_attendance_date(payload.get("date"))
        if not pay_date:
            return _no_store_json({"error": "Valid payment date (YYYY-MM-DD) is required."}, 400)

        fee_head = str(payload.get("feeHead") or "Tuition Fee").strip() or "Tuition Fee"
        payment_mode = str(payload.get("paymentMode") or "Cash").strip() or "Cash"
        remarks = str(payload.get("remarks") or "").strip()

        students = _load_erp_collection("erp_students", ERP_STUDENTS_TMP_FILE)
        fee_docs = _load_erp_collection("erp_fees", ERP_FEES_TMP_FILE)
        fee_by_adm = {_normalize_admission_no_token(d.get("admissionNo") or d.get("id")): d for d in fee_docs}

        # Pre-compute sequential receipt number base once across entire batch
        max_seq = 1000
        for d in fee_docs:
            for p in d.get("payments") or []:
                m_rcp = re.match(r"^VBHS-RCP-\d{4}-(\d+)$", str(p.get("receiptNo") or ""))
                if m_rcp:
                    max_seq = max(max_seq, int(m_rcp.group(1)))
        year_str = _ist_today_str()[:4]

        docs_to_save = {}
        first_receipt = None
        first_ledger = None
        for adm_input in adm_list:
            student = _find_student_by_admission_no(students, adm_input)
            if not student:
                return _no_store_json({"error": f"Student record {adm_input} not found."}, 404)
            stu_is_iit = is_iit_eligible(student.get("grade"), student.get("section"))
            if fee_head == "IIT Fee" and not stu_is_iit:
                return _no_store_json({"error": "IIT Fee is only applicable for Class 6 to Class 9 Section D."}, 400)
            adm_no = str(student.get("admissionNo") or "").strip().upper()
            adm_tok = _normalize_admission_no_token(adm_no)
            existing = dict(fee_by_adm.get(adm_tok) or {})
            max_seq += 1
            receipt_no = f"VBHS-RCP-{year_str}-{max_seq:04d}"
            payment = {
                "receiptNo": receipt_no,
                "date": pay_date,
                "amount": amount,
                "feeHead": fee_head,
                "paymentMode": payment_mode,
                "remarks": remarks,
                "recordedBy": user.get("username", ""),
                "recordedAt": now_iso,
            }
            payments = list(existing.get("payments") or [])
            payments.insert(0, payment)
            doc_id = _safe_student_doc_id(adm_no)
            doc = {
                "id": doc_id,
                "admissionNo": adm_no,
                "studentName": str(student.get("studentName") or ""),
                "grade": str(student.get("grade") or ""),
                "section": str(student.get("section") or "A"),
                "totalFee": float(existing.get("totalFee") or 0),
                "iitFee": round(max(0.0, float(existing.get("iitFee") or 0)), 2) if stu_is_iit else 0.0,
                "concession": float(existing.get("concession") or 0),
                "payments": payments,
                "updatedAt": now_iso,
            }
            docs_to_save[doc_id] = doc
            if first_receipt is None:
                first_receipt = payment
                first_ledger = _build_student_fee_view(student, doc)

        _batch_save_erp_docs("erp_fees", ERP_FEES_TMP_FILE, docs_to_save)
        _log_audit_event(
            "FEE_COLLECT",
            user,
            target=adm_list[0] if len(adm_list) == 1 else f"{len(adm_list)} students",
            details={"action_type": "record_fee_payment", "affectedCount": len(docs_to_save), "amount": amount, "feeHead": fee_head, "paymentMode": payment_mode, "date": pay_date, "actionId": action_id},
            source="ai_assistant",
        )
        return _no_store_json({
            "ok": True,
            "message": (
                f"Recorded {_ai_format_inr(amount)} fee payment for {first_ledger['studentName']} (Receipt {first_receipt['receiptNo']})."
                if len(docs_to_save) == 1 and first_ledger and first_receipt
                else f"Recorded {_ai_format_inr(amount)} fee payment for {len(docs_to_save)} students."
            ),
            "refresh_targets": ["fees"],
            "receipt": first_receipt,
        })

    # 7b. Execute set_fee_structure / update_fee / fee_structure / edit_fee_receipt / delete_fee_receipt (Principal Only)
    if action_type in ("update_fee", "fee_structure", "set_fee_structure", "edit_fee_receipt", "delete_fee_receipt"):
        mode = str(payload.get("mode") or "").strip().lower()
        students = _load_erp_collection("erp_students", ERP_STUDENTS_TMP_FILE)
        fee_docs = _load_erp_collection("erp_fees", ERP_FEES_TMP_FILE)
        fee_by_adm = {_normalize_admission_no_token(d.get("admissionNo") or d.get("id")): d for d in fee_docs}

        if mode == "bulk_structure":
            items = payload.get("items") if isinstance(payload.get("items"), list) else []
            if not items:
                return _no_store_json({"error": "items list is required for bulk_structure."}, 400)
            docs_to_save = {}
            for item in items:
                if not isinstance(item, dict):
                    continue
                stu = _find_student_by_admission_no(students, item.get("admissionNo"))
                if not stu:
                    continue
                adm_no = _stu_adm(stu)
                adm_tok = _normalize_admission_no_token(adm_no)
                existing = dict(fee_by_adm.get(adm_tok) or {})
                stu_is_iit = is_iit_eligible(stu.get("grade"), stu.get("section"))
                doc_id = str(existing.get("id") or _safe_student_doc_id(adm_no))
                try:
                    t_fee = round(max(0.0, float(item.get("totalFee") if item.get("totalFee") is not None else existing.get("totalFee", 0))), 2)
                    i_fee = round(max(0.0, float(item.get("iitFee") if item.get("iitFee") is not None else existing.get("iitFee", 0))), 2) if stu_is_iit else 0.0
                    c_fee = round(max(0.0, float(item.get("concession") if item.get("concession") is not None else existing.get("concession", 0))), 2)
                except (TypeError, ValueError):
                    return _no_store_json({"error": "Invalid numeric fee values."}, 400)
                docs_to_save[doc_id] = {
                    "id": doc_id,
                    "admissionNo": adm_no,
                    "studentName": str(stu.get("studentName") or ""),
                    "grade": str(stu.get("grade") or ""),
                    "section": str(stu.get("section") or "A"),
                    "totalFee": t_fee,
                    "iitFee": i_fee,
                    "concession": c_fee,
                    "payments": [dict(p) for p in (existing.get("payments") or []) if isinstance(p, dict)],
                    "updatedAt": now_iso,
                }
            if not docs_to_save:
                return _no_store_json({"error": "No matching students updated."}, 404)
            _batch_save_erp_docs("erp_fees", ERP_FEES_TMP_FILE, docs_to_save)
            _log_audit_event(
                "FEE_STRUCTURE_UPDATE",
                user,
                target=f"{len(docs_to_save)} student(s)",
                details={"action_type": action_type, "feeMode": payload.get("feeMode"), "field": payload.get("field"), "value": payload.get("value"), "affectedCount": len(docs_to_save), "actionId": action_id},
                source="ai_assistant",
            )
            return _no_store_json({
                "ok": True,
                "message": f"Updated fee structure across {len(docs_to_save)} student(s) successfully.",
                "refresh_targets": ["fees"],
            })

        if mode == "bulk_delete_receipts":
            items = payload.get("items") if isinstance(payload.get("items"), list) else []
            if not items:
                return _no_store_json({"error": "items list is required for bulk_delete_receipts."}, 400)
            by_adm_rcps = {}
            for it in items:
                if isinstance(it, dict) and it.get("admissionNo") and it.get("receiptNo"):
                    by_adm_rcps.setdefault(str(it["admissionNo"]).strip().upper(), set()).add(str(it["receiptNo"]).strip().upper())
            docs_to_save = {}
            deleted_rcps = 0
            for adm_no, rcp_set in by_adm_rcps.items():
                stu = _find_student_by_admission_no(students, adm_no)
                if not stu:
                    continue
                adm_tok = _normalize_admission_no_token(adm_no)
                existing = dict(fee_by_adm.get(adm_tok) or {})
                doc_id = str(existing.get("id") or _safe_student_doc_id(adm_no))
                old_pays = [dict(p) for p in (existing.get("payments") or []) if isinstance(p, dict)]
                new_pays = [p for p in old_pays if str(p.get("receiptNo") or "").strip().upper() not in rcp_set]
                if len(new_pays) < len(old_pays):
                    deleted_rcps += (len(old_pays) - len(new_pays))
                    stu_is_iit = is_iit_eligible(stu.get("grade"), stu.get("section"))
                    docs_to_save[doc_id] = {
                        "id": doc_id,
                        "admissionNo": adm_no,
                        "studentName": str(stu.get("studentName") or ""),
                        "grade": str(stu.get("grade") or ""),
                        "section": str(stu.get("section") or "A"),
                        "totalFee": float(existing.get("totalFee") or 0),
                        "iitFee": round(max(0.0, float(existing.get("iitFee") or 0)), 2) if stu_is_iit else 0.0,
                        "concession": float(existing.get("concession") or 0),
                        "payments": new_pays,
                        "updatedAt": now_iso,
                    }
            if docs_to_save:
                _batch_save_erp_docs("erp_fees", ERP_FEES_TMP_FILE, docs_to_save)
            _log_audit_event(
                "FEE_RECEIPT_DELETE",
                user,
                target=f"{deleted_rcps} receipt(s)",
                details={"action_type": action_type, "affectedCount": deleted_rcps, "actionId": action_id},
                source="ai_assistant",
            )
            return _no_store_json({
                "ok": True,
                "message": f"Deleted {deleted_rcps} fee receipt(s) successfully.",
                "refresh_targets": ["fees"],
            })

        adm_input = str(payload.get("admissionNo") or "").strip()
        if not adm_input:
            return _no_store_json({"error": "admissionNo is required."}, 400)

        student = _find_student_by_admission_no(students, adm_input)
        if not student:
            return _no_store_json({"error": "Student record not found."}, 404)

        adm_no = str(student.get("admissionNo") or "").strip().upper()
        adm_tok = _normalize_admission_no_token(adm_no)
        existing = dict(next((d for d in fee_docs if _normalize_admission_no_token(d.get("admissionNo") or d.get("id")) == adm_tok), {}))
        doc_id = str(existing.get("id") or _safe_student_doc_id(adm_no))
        stu_is_iit = is_iit_eligible(student.get("grade"), student.get("section"))
        payments = [dict(p) for p in (existing.get("payments") or []) if isinstance(p, dict)]

        if mode in ("delete_receipt", "edit_receipt"):
            rcp_no = str(payload.get("receiptNo") or "").strip().upper()
            match_idx = next((i for i, p in enumerate(payments) if str(p.get("receiptNo") or "").strip().upper() == rcp_no), None)
            if match_idx is None:
                return _no_store_json({"error": f"Receipt {rcp_no} not found."}, 404)

            if mode == "delete_receipt":
                payments.pop(match_idx)
                doc = {
                    "id": doc_id,
                    "admissionNo": adm_no,
                    "studentName": str(student.get("studentName") or ""),
                    "grade": str(student.get("grade") or ""),
                    "section": str(student.get("section") or "A"),
                    "totalFee": float(existing.get("totalFee") or 0),
                    "iitFee": round(max(0.0, float(existing.get("iitFee") or 0)), 2) if stu_is_iit else 0.0,
                    "concession": float(existing.get("concession") or 0),
                    "payments": payments,
                    "updatedAt": now_iso,
                }
                _save_erp_doc("erp_fees", ERP_FEES_TMP_FILE, doc_id, doc)
                _log_audit_event("FEE_RECEIPT_DELETE", user, target=f"{adm_no}/{rcp_no}", details={"action_type": action_type, "receiptNo": rcp_no, "affectedCount": 1, "actionId": action_id}, source="ai_assistant")
                return _no_store_json({"ok": True, "message": f"Deleted fee receipt {rcp_no} for {student.get('studentName')} ({adm_no}).", "refresh_targets": ["fees"]})

            try:
                amount = round(float(payload.get("amount") or 0), 2)
                if amount <= 0:
                    raise ValueError
            except (TypeError, ValueError):
                return _no_store_json({"error": "Payment amount must be greater than 0."}, 400)
            pay_date = _normalize_attendance_date(payload.get("date")) or payments[match_idx].get("date") or _ist_today_str()
            fee_head = str(payload.get("feeHead") or payments[match_idx].get("feeHead") or "Tuition Fee").strip()
            if fee_head == "IIT Fee" and not stu_is_iit:
                return _no_store_json({"error": "IIT Fee is only applicable for Class 6 to Class 9 Section D."}, 400)
            payment_mode = str(payload.get("paymentMode") or payments[match_idx].get("paymentMode") or "Cash").strip()
            remarks = str(payload.get("remarks") or "").strip()
            payments[match_idx] = {
                **payments[match_idx],
                "amount": amount,
                "feeHead": fee_head,
                "paymentMode": payment_mode,
                "date": pay_date,
                "remarks": remarks,
                "updatedBy": user.get("username", ""),
                "updatedAt": now_iso,
            }
            doc = {
                "id": doc_id,
                "admissionNo": adm_no,
                "studentName": str(student.get("studentName") or ""),
                "grade": str(student.get("grade") or ""),
                "section": str(student.get("section") or "A"),
                "totalFee": float(existing.get("totalFee") or 0),
                "iitFee": round(max(0.0, float(existing.get("iitFee") or 0)), 2) if stu_is_iit else 0.0,
                "concession": float(existing.get("concession") or 0),
                "payments": payments,
                "updatedAt": now_iso,
            }
            _save_erp_doc("erp_fees", ERP_FEES_TMP_FILE, doc_id, doc)
            _log_audit_event("FEE_RECEIPT_EDIT", user, target=f"{adm_no}/{rcp_no}", details={"action_type": action_type, "receiptNo": rcp_no, "amount": amount, "affectedCount": 1, "actionId": action_id}, source="ai_assistant")
            return _no_store_json({"ok": True, "message": f"Updated fee receipt {rcp_no} for {student.get('studentName')}.", "refresh_targets": ["fees"]})

        # Fallback single structure
        try:
            total_fee = round(max(0.0, float(payload.get("totalFee") if payload.get("totalFee") is not None else existing.get("totalFee", 0))), 2)
            iit_fee = round(max(0.0, float(payload.get("iitFee") if payload.get("iitFee") is not None else existing.get("iitFee", 0))), 2) if stu_is_iit else 0.0
            concession = round(max(0.0, float(payload.get("concession") if payload.get("concession") is not None else existing.get("concession", 0))), 2)
        except (TypeError, ValueError):
            return _no_store_json({"error": "Invalid fee structure numbers."}, 400)
        doc = {
            "id": doc_id, "admissionNo": adm_no, "studentName": str(student.get("studentName") or ""),
            "grade": str(student.get("grade") or ""), "section": str(student.get("section") or "A"),
            "totalFee": total_fee, "iitFee": iit_fee, "concession": concession, "payments": payments, "updatedAt": now_iso,
        }
        _save_erp_doc("erp_fees", ERP_FEES_TMP_FILE, doc_id, doc)
        _log_audit_event("FEE_STRUCTURE_UPDATE", user, target=adm_no, details={"action_type": action_type, "affectedCount": 1, "totalFee": total_fee, "concession": concession, "actionId": action_id}, source="ai_assistant")
        return _no_store_json({"ok": True, "message": f"Updated fee structure for {student.get('studentName')} ({adm_no}).", "refresh_targets": ["fees"]})

    # 8. Execute add_student / add_students (Principal Only — batched in chunks of 400)
    if action_type in ("add_student", "add_students"):
        raw_list = payload.get("students") if isinstance(payload.get("students"), list) else []
        if not raw_list:
            raw_list = [payload]

        students = _load_erp_collection("erp_students", ERP_STUDENTS_TMP_FILE)
        existing_adms = {_stu_adm(s) for s in students}
        docs_to_save = {}
        added_names = []
        for item in raw_list:
            if not isinstance(item, dict):
                continue
            stu_name = str(item.get("studentName") or "").strip()
            grade = _normalize_erp_grade(item.get("grade"))
            section = _normalize_erp_section(item.get("section") or "A")
            birth_date = _normalize_dob(item.get("birthDate") or "2015-01-01") or "2015-01-01"
            if not stu_name or not grade or not section:
                return _no_store_json({"error": "studentName, valid grade, and section are required."}, 400)
            admission_no = str(item.get("admissionNo") or "").strip().upper() or _next_admission_no(students)
            if admission_no in existing_adms:
                return _no_store_json({"error": f"Admission No. {admission_no} already exists."}, 409)
            roll_no = str(item.get("rollNo") or "").strip() or _next_roll_no(students, grade, section)
            gender = "Female" if str(item.get("gender") or "").strip().lower() == "female" else "Male"
            doc_id = _safe_student_doc_id(admission_no)
            new_stu = {
                "id": doc_id,
                "admissionNo": admission_no,
                "rollNo": roll_no,
                "studentName": stu_name,
                "grade": grade,
                "section": section,
                "stream": "IIT" if is_iit_eligible(grade, section) else "",
                "gender": gender,
                "guardianName": str(item.get("guardianName") or "").strip(),
                "phone": str(item.get("phone") or "").strip(),
                "email": str(item.get("email") or "").strip(),
                "birthDate": birth_date,
                "address": str(item.get("address") or "").strip(),
                "status": "Active",
                "createdAt": now_iso,
                "updatedAt": now_iso,
            }
            students.append(new_stu)
            existing_adms.add(admission_no)
            docs_to_save[doc_id] = new_stu
            added_names.append(f"{stu_name} ({admission_no})")

        _batch_save_erp_docs("erp_students", ERP_STUDENTS_TMP_FILE, docs_to_save)
        _log_audit_event("STUDENT_CREATE", user, target=added_names[0] if len(added_names) == 1 else f"{len(added_names)} students", details={"action_type": action_type, "affectedCount": len(docs_to_save), "actionId": action_id}, source="ai_assistant")
        return _no_store_json({
            "ok": True,
            "message": f"Added {added_names[0]}." if len(added_names) == 1 else f"Added {len(added_names)} new students to ERP.",
            "refresh_targets": ["students"],
        })

    # 9. Execute delete_student / delete_students (Principal Only — 400-doc batched deletes)
    if action_type in ("delete_student", "delete_students"):
        adm_list = [str(a).strip() for a in (payload.get("admissionNos") or []) if str(a).strip()]
        if not adm_list and str(payload.get("admissionNo") or "").strip():
            adm_list = [str(payload.get("admissionNo") or "").strip()]
        if not adm_list:
            return _no_store_json({"error": "admissionNo or admissionNos is required."}, 400)
        students = _load_erp_collection("erp_students", ERP_STUDENTS_TMP_FILE)
        doc_ids = []
        del_names = []
        for adm_in in adm_list:
            ex = _find_student_by_admission_no(students, adm_in)
            if ex:
                doc_ids.append(str(ex.get("id") or _safe_student_doc_id(ex["admissionNo"])))
                del_names.append(f"{ex.get('studentName')} ({ex['admissionNo']})")
        if not doc_ids:
            return _no_store_json({"error": "Student(s) not found."}, 404)
        _batch_delete_erp_docs("erp_students", ERP_STUDENTS_TMP_FILE, doc_ids)
        _log_audit_event("STUDENT_DELETE", user, target=adm_list[0] if len(adm_list) == 1 else f"{len(doc_ids)} students", details={"action_type": action_type, "affectedCount": len(doc_ids), "actionId": action_id}, source="ai_assistant")
        return _no_store_json({
            "ok": True,
            "message": f"Deleted student {del_names[0]} permanently." if len(del_names) == 1 else f"Permanently deleted {len(del_names)} students.",
            "refresh_targets": ["students", "attendance", "marks", "fees"],
        })

    # 10. Execute update_student / update_students / update_student_details (Principal Only — batched in chunks of 400)
    if action_type in ("update_student", "update_students", "update_student_details"):
        updates_list = payload.get("updatesList") if isinstance(payload.get("updatesList"), list) else []
        if not updates_list:
            adm_in = str(payload.get("admissionNo") or "").strip()
            upd_dict = payload.get("updates") if isinstance(payload.get("updates"), dict) else {}
            if adm_in and upd_dict:
                updates_list = [{"admissionNo": adm_in, "updates": upd_dict}]
        if not updates_list:
            return _no_store_json({"error": "updatesList or (admissionNo, updates) is required."}, 400)

        students = _load_erp_collection("erp_students", ERP_STUDENTS_TMP_FILE)
        docs_to_save = {}
        updated_names = []
        for entry in updates_list:
            if not isinstance(entry, dict):
                continue
            adm_input = str(entry.get("admissionNo") or "").strip()
            updates = entry.get("updates") if isinstance(entry.get("updates"), dict) else {}
            if not adm_input or not updates:
                continue
            existing = _find_student_by_admission_no(students, adm_input)
            if not existing:
                return _no_store_json({"error": f"Student {adm_input} not found."}, 404)

            updated = dict(existing)
            if "admissionNo" in updates and str(updates["admissionNo"] or "").strip() == "":
                return _no_store_json({"error": "Admission No is a compulsory field and cannot be left empty."}, 400)
            if "studentName" in updates:
                sn = str(updates["studentName"] or "").strip()
                if not sn:
                    return _no_store_json({"error": "Student Name is a compulsory field and cannot be left empty."}, 400)
                updated["studentName"] = sn
            if "grade" in updates:
                ng = _normalize_erp_grade(updates["grade"])
                if not ng:
                    return _no_store_json({"error": f"Invalid grade: {updates['grade']}"}, 400)
                updated["grade"] = ng
            if "section" in updates:
                sec_in = str(updates["section"] or "").strip()
                if not sec_in:
                    return _no_store_json({"error": "Section is a compulsory field and cannot be left empty."}, 400)
                updated["section"] = _normalize_erp_section(sec_in)
            if "rollNo" in updates:
                updated["rollNo"] = str(updates["rollNo"] or "").strip()
                for k_alias in ("roll_no", "rollNumber"):
                    updated.pop(k_alias, None)
            if "gender" in updates:
                g_raw = str(updates["gender"] or "").strip().lower()
                updated["gender"] = "" if not g_raw else ("Female" if g_raw == "female" else "Male")
            if "guardianName" in updates:
                updated["guardianName"] = str(updates["guardianName"] or "").strip()
                for k_alias in ("guardian_name", "parentName"):
                    updated.pop(k_alias, None)
            if "phone" in updates:
                updated["phone"] = str(updates["phone"] or "").strip()
                for k_alias in ("mobile", "contact", "parent_phone"):
                    updated.pop(k_alias, None)
            if "email" in updates:
                updated["email"] = str(updates["email"] or "").strip()
            if "address" in updates:
                updated["address"] = str(updates["address"] or "").strip()
            if "bloodGroup" in updates:
                updated["bloodGroup"] = str(updates["bloodGroup"] or "").strip()
            if "notes" in updates:
                updated["notes"] = str(updates["notes"] or "").strip()
            if "remarks" in updates:
                updated["remarks"] = str(updates["remarks"] or "").strip()
            if "status" in updates:
                st_raw = str(updates["status"] or "").strip().lower()
                if not st_raw:
                    return _no_store_json({"error": "Status is a compulsory field and cannot be left empty."}, 400)
                updated["status"] = "Inactive" if st_raw == "inactive" else "Active"
            if "birthDate" in updates:
                raw_bd = str(updates["birthDate"] or "").strip()
                if not raw_bd:
                    updated["birthDate"] = ""
                else:
                    nd = _normalize_dob(raw_bd)
                    if not nd:
                        return _no_store_json({"error": "Invalid birthDate format. Expected YYYY-MM-DD."}, 400)
                    updated["birthDate"] = nd

            updated["stream"] = "IIT" if is_iit_eligible(updated.get("grade"), updated.get("section")) else ""
            doc_id = str(existing.get("id") or _safe_student_doc_id(existing["admissionNo"]))
            updated["id"] = doc_id
            updated["updatedAt"] = now_iso
            docs_to_save[doc_id] = updated
            updated_names.append(f"{updated.get('studentName')} ({existing['admissionNo']})")

        _batch_save_erp_docs("erp_students", ERP_STUDENTS_TMP_FILE, docs_to_save)
        _log_audit_event(
            "STUDENT_UPDATE",
            user,
            target=updated_names[0] if len(updated_names) == 1 else f"{len(docs_to_save)} students",
            details={"action_type": action_type, "affectedCount": len(docs_to_save), "actionId": action_id},
            source=audit_source,
        )
        return _no_store_json({
            "ok": True,
            "message": (
                f"Updated profile for {updated_names[0]}."
                if len(updated_names) == 1
                else f"Updated {len(updated_names)} student record(s) successfully."
            ),
            "refresh_targets": ["students", "attendance", "marks", "fees"],
        })

    # 11. Execute manage_teachers (Principal Only — create/update/activate/deactivate/delete single OR bulk)
    if action_type == "manage_teachers":
        t_act = str(payload.get("teacherAction") or "").strip().lower()
        if t_act == "create":
            t_data = payload.get("teacher") if isinstance(payload.get("teacher"), dict) else {}
            uname = str(t_data.get("username") or "").strip().lower()
            name = str(t_data.get("name") or "").strip()
            pw = str(t_data.get("password") or "").strip()
            ag = _parse_teacher_grade_scope(t_data.get("assignedGrade"))
            as_ = _parse_teacher_section_scope(t_data.get("assignedSection"))
            if not uname or uname == "principal" or not name or not pw or not ag or not as_:
                return _no_store_json({"error": "Invalid teacher fields."}, 400)
            teachers = _get_all_teachers()
            if any(str(t.get("username") or "").strip().lower() == uname for t in teachers):
                return _no_store_json({"error": f"Teacher '{uname}' already exists."}, 409)
            rec = {
                "id": _safe_erp_doc_id(uname),
                "username": uname,
                "password": pw,
                "name": name,
                "title": str(t_data.get("title") or "Class Teacher").strip() or "Class Teacher",
                "assignedGrade": ag,
                "assignedSection": as_,
                "status": "Active",
                "createdAt": now_iso,
                "updatedAt": now_iso,
            }
            _save_teacher(uname, rec)
            _log_audit_event("TEACHER_CREATE", user, target=uname, details={"action_type": "manage_teachers", "affectedCount": 1, "actionId": action_id}, source="ai_assistant")
            return _no_store_json({"ok": True, "message": f"Created teacher account '{uname}'.", "refresh_targets": ["teachers"]})

        usernames = [str(u).strip().lower() for u in (payload.get("usernames") or []) if str(u).strip() and str(u).strip().lower() != "principal"]
        if not usernames:
            return _no_store_json({"error": "usernames list is required."}, 400)
        teachers = _get_all_teachers()
        by_u = {str(t.get("username") or "").strip().lower(): t for t in teachers}

        if t_act == "delete":
            doc_ids = [_safe_erp_doc_id(u) for u in usernames if u in by_u]
            _batch_delete_erp_docs("erp_teachers", ERP_TEACHERS_TMP_FILE, doc_ids)
            _log_audit_event("TEACHER_DELETE", user, target=", ".join(usernames[:5]), details={"action_type": "manage_teachers", "affectedCount": len(doc_ids), "actionId": action_id}, source="ai_assistant")
            return _no_store_json({"ok": True, "message": f"Deleted {len(doc_ids)} teacher account(s).", "refresh_targets": ["teachers"]})

        upd = payload.get("updates") if isinstance(payload.get("updates"), dict) else {}
        docs_to_save = {}
        for u in usernames:
            ex = by_u.get(u)
            if not ex:
                continue
            rec = dict(ex)
            if "assignedGrade" in upd:
                ag = _parse_teacher_grade_scope(upd["assignedGrade"])
                if ag:
                    rec["assignedGrade"] = ag
            if "assignedSection" in upd:
                as_ = _parse_teacher_section_scope(upd["assignedSection"])
                if as_:
                    rec["assignedSection"] = as_
            if "password" in upd and str(upd["password"]).strip():
                rec["password"] = str(upd["password"]).strip()
            if "title" in upd and str(upd["title"]).strip():
                rec["title"] = str(upd["title"]).strip()
            if "status" in upd:
                rec["status"] = "Inactive" if str(upd["status"]).strip().lower() == "inactive" else "Active"
            rec["updatedAt"] = now_iso
            did = _safe_erp_doc_id(u)
            rec["id"] = did
            docs_to_save[did] = rec

        if docs_to_save:
            _batch_save_erp_docs("erp_teachers", ERP_TEACHERS_TMP_FILE, docs_to_save)
        _log_audit_event("TEACHER_UPDATE", user, target=f"{len(docs_to_save)} teacher(s)", details={"action_type": "manage_teachers", "teacherAction": t_act, "affectedCount": len(docs_to_save), "actionId": action_id}, source="ai_assistant")
        return _no_store_json({"ok": True, "message": f"Updated {len(docs_to_save)} teacher account(s).", "refresh_targets": ["teachers"]})

    return _no_store_json({"error": f"Unsupported action_type: {action_type}"}, 400)


@app.route("/download-apk", methods=["GET"])
@app.route("/api/download-apk", methods=["GET"])
def download_apk():
    candidate_paths = [
        os.path.join(os.path.dirname(BASE_DIR), "apk", "VijayaBharathiSchool.apk"),
        os.path.join(BASE_DIR, "VijayaBharathiSchool.apk"),
    ]
    for apk_path in candidate_paths:
        if os.path.exists(apk_path):
            return send_file(apk_path, as_attachment=True, download_name="VijayaBharathiSchool.apk")
    return jsonify({"error": "APK file not found"}), 404


if __name__ == "__main__":
    load_seats()
    port = int(os.environ.get("PORT", 8000))
    app.run(host="0.0.0.0", port=port, debug=True)
