import os
import io
import re
import hmac
import json
import uuid
import datetime
import threading
from flask import Flask, request, jsonify, send_file, make_response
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
    allow_headers=["Content-Type", "Authorization", "X-Admin-Password"],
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
ADMIN_PASSWORD = os.environ.get("ADMIN_PASSWORD", "").strip()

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
    is_authorized, _ = verify_auth_token()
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
    is_authorized, _ = verify_auth_token()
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
        return jsonify({"success": True, "message": f"Updated admission {admission_id} to {new_status}."})
    return jsonify({"error": "Admission record not found"}), 404


@app.route("/api/admin/delete-admission", methods=["POST"])
def delete_admission_route():
    is_authorized, _ = verify_auth_token()
    if not is_authorized:
        return jsonify({"error": "Unauthorized"}), 401

    data = request.json or {}
    admission_id = data.get("id")

    if not admission_id:
        return jsonify({"error": "Missing id"}), 400

    if delete_admission_record(admission_id):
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
        return jsonify({"success": True, "message": f"Deleted message {message_id}."})
    return jsonify({"error": "Message not found"}), 404


@app.route("/api/settings", methods=["GET", "PUT"])
def public_settings():
    if request.method == "GET":
        settings = load_settings()
        return _no_store_json({
            "approvePublicGalleryPosts": settings.get("approvePublicGalleryPosts", True),
            "admissions_open": settings.get("admissions_open", True),
            "admissions_closed_message": settings.get(
                "admissions_closed_message", DEFAULT_ADMISSIONS_CLOSED_MESSAGE
            ),
        })

    is_authorized, _ = verify_auth_token()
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

    return _no_store_json({
        "success": True,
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

    return _no_store_json({
        "success": True,
        "message": "App settings updated successfully.",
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
        is_authorized, _ = verify_auth_token()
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
            return jsonify({
                "success": True,
                "className": class_name,
                "total": class_iit["total"],
                "allocated": class_iit["allocated"],
            })


@app.route("/api/submit-memory", methods=["POST"])
def submit_memory_legacy():
    return post_memory()


@app.route("/api/memories", methods=["POST"])
def post_memory():
    try:
        data = request.json or {}
        name = data.get("name") or data.get("fullName")
        text = data.get("text") or data.get("memoryProse")

        if not name or not text:
            return jsonify({"error": "Name/fullName and text/memoryProse are required"}), 400

        now_local = datetime.datetime.now()
        new_memory = {
            "id": data.get("id") or f"mem_{int(now_local.timestamp() * 1000)}",
            "name": name,
            "fullName": name,
            "relationship": data.get("relationship") or data.get("relationshipOrBatch") or "",
            "relationshipOrBatch": data.get("relationshipOrBatch") or data.get("relationship") or "",
            "text": text,
            "memoryProse": text,
            "image": data.get("image") or data.get("photoUrl") or "",
            "photoUrl": data.get("photoUrl") or data.get("image") or "",
            "status": data.get("status") or "pending",
            "submissionDate": now_local.isoformat(),
        }
        add_gallery_memory_record(new_memory)

        return jsonify({"success": True, "message": "Memory submitted successfully.", "memory": new_memory})
    except Exception as e:
        return jsonify({"error": str(e)}), 500


@app.route("/api/memories/pending", methods=["GET"])
def get_pending_memories():
    is_authorized, result = verify_auth_token()
    if not is_authorized:
        return jsonify({"error": f"Unauthorized: {result}"}), 401

    try:
        memories = load_gallery_memories()
        pending = [m for m in memories if m.get("status", "").lower() == "pending"]
        return jsonify(pending)
    except Exception as e:
        return jsonify({"error": str(e)}), 500


@app.route("/api/memories/approved", methods=["GET"])
def get_approved_memories():
    try:
        memories = load_gallery_memories()
        approved = [m for m in memories if m.get("status", "").lower() == "approved"]
        return jsonify(approved)
    except Exception as e:
        return jsonify({"error": str(e)}), 500


@app.route("/api/memories/<string:memory_id>", methods=["PUT"])
def update_memory_status(memory_id):
    is_authorized, result = verify_auth_token()
    if not is_authorized:
        return jsonify({"error": f"Unauthorized: {result}"}), 401

    try:
        data = request.json or {}
        new_status = data.get("status")
        if not new_status:
            return jsonify({"error": "Status is required"}), 400

        if update_gallery_memory_status_record(memory_id, new_status):
            return jsonify({"success": True, "message": f"Memory {memory_id} updated to {new_status}."})
        return jsonify({"error": "Memory not found"}), 404
    except Exception as e:
        return jsonify({"error": str(e)}), 500


@app.route("/api/memories/<string:memory_id>", methods=["DELETE"])
def delete_memory(memory_id):
    is_authorized, result = verify_auth_token()
    if not is_authorized:
        return jsonify({"error": f"Unauthorized: {result}"}), 401

    try:
        if delete_gallery_memory_record(memory_id):
            return jsonify({"success": True, "message": f"Memory {memory_id} deleted."})
        return jsonify({"error": "Memory not found"}), 404
    except Exception as e:
        return jsonify({"error": str(e)}), 500


@app.route("/api/notices", methods=["GET", "POST"])
def notices_collection():
    if request.method == "GET":
        notices = load_notices()
        return _no_store_json(notices)

    is_authorized, _ = verify_auth_token()
    if not is_authorized:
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
    return _no_store_json({"success": True, "notice": saved}, 201)


@app.route("/api/notices/<string:notice_id>", methods=["PUT", "DELETE"])
def notice_item(notice_id):
    is_authorized, _ = verify_auth_token()
    if not is_authorized:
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
        return _no_store_json({"success": True, "notice": updated})

    if delete_notice_record(notice_id):
        return _no_store_json({"success": True, "message": f"Deleted notice {notice_id}."})
    return jsonify({"error": "Notice not found"}), 404


@app.route("/download-apk", methods=["GET"])
def download_apk():
    apk_path = os.path.join(os.path.dirname(BASE_DIR), "mobile_app", "Vijaya_Bharathi_Admin.apk")
    if os.path.exists(apk_path):
        return send_file(apk_path, as_attachment=True, download_name="Vijaya_Bharathi_Admin.apk")
    return jsonify({"error": "APK file not found"}), 404


if __name__ == "__main__":
    load_seats()
    port = int(os.environ.get("PORT", 8000))
    app.run(host="0.0.0.0", port=port, debug=True)
