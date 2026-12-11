import os
import json
import datetime
from flask import Flask, request, jsonify, send_file
from flask_cors import CORS
import threading

# Import python-docx for document generation
try:
    import docx
except ImportError:
    docx = None

# Import google-generativeai for chatbot proxy
try:
    import google.generativeai as genai
except ImportError:
    genai = None

app = Flask(__name__)
CORS(app, resources={r"/*": {"origins": "*"}})

# Initialize Firebase Admin SDK for auth token verification
import firebase_admin
from firebase_admin import auth

try:
    firebase_admin.get_app()
except ValueError:
    try:
        firebase_admin.initialize_app()
        print("Firebase Admin SDK initialized successfully.")
    except Exception as e:
        print(f"Warning: Firebase Admin SDK could not be initialized: {e}")

# Thread safety lock for seats.json
file_lock = threading.Lock()

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
SEATS_FILE = os.path.join(BASE_DIR, "seats.json")
DOCX_FILE = os.path.join(BASE_DIR, "Admissions_2026.docx")
ADMIN_PASSWORD = os.environ.get("ADMIN_PASSWORD", "Admin@VBHS2026")
SETTINGS_FILE = os.path.join(BASE_DIR, "settings.json")

def load_settings():
    default_settings = {
        "iit_seats": {
            "Class 6": { "total": 10, "allocated": 0 },
            "Class 7": { "total": 10, "allocated": 0 },
            "Class 8": { "total": 10, "allocated": 0 },
            "Class 9": { "total": 10, "allocated": 0 }
        },
        "approvePublicGalleryPosts": True
    }
    if not os.path.exists(SETTINGS_FILE):
        return default_settings
    try:
        with open(SETTINGS_FILE, "r") as f:
            data = json.load(f)
            # Ensure keys exist
            if "iit_seats" not in data:
                data["iit_seats"] = {
                    "Class 6": { "total": 10, "allocated": 0 },
                    "Class 7": { "total": 10, "allocated": 0 },
                    "Class 8": { "total": 10, "allocated": 0 },
                    "Class 9": { "total": 10, "allocated": 0 }
                }
            if "approvePublicGalleryPosts" not in data:
                data["approvePublicGalleryPosts"] = True
            return data
    except Exception:
        return default_settings

def save_settings(settings):
    try:
        with open(SETTINGS_FILE, "w") as f:
            json.dump(settings, f, indent=2)
        return True
    except Exception:
        return False

# Classes list validation
VALID_CLASSES = [
    "LKG", "UKG", 
    "Class 1", "Class 2", "Class 3", "Class 4", "Class 5",
    "Class 6", "Class 7", "Class 8", "Class 9", "Class 10"
]

DEFAULT_SEATS_MAP = {
    "LKG": { "availableSeats": 5, "status": "Seats Filling Fast" },
    "UKG": { "availableSeats": 0, "status": "House Full" },
    "Class 1": { "availableSeats": 20, "status": "Admissions Open" },
    "Class 2": { "availableSeats": 12, "status": "Admissions Open" },
    "Class 3": { "availableSeats": 8, "status": "Admissions Open" },
    "Class 4": { "availableSeats": 2, "status": "Seats Filling Fast" },
    "Class 5": { "availableSeats": 15, "status": "Admissions Open" },
    "Class 6": { "availableSeats": 10, "status": "Admissions Open" },
    "Class 7": { "availableSeats": 25, "status": "Admissions Open" },
    "Class 8": { "availableSeats": 3, "status": "Seats Filling Fast" },
    "Class 9": { "availableSeats": 0, "status": "House Full" },
    "Class 10": { "availableSeats": 0, "status": "House Full" }
}

def load_seats():
    with file_lock:
        if not os.path.exists(SEATS_FILE):
            with open(SEATS_FILE, "w") as f:
                json.dump(DEFAULT_SEATS_MAP, f, indent=2)
            return DEFAULT_SEATS_MAP
        
        try:
            with open(SEATS_FILE, "r") as f:
                data = json.load(f)
                # Convert old format to new format if needed
                first_val = next(iter(data.values()))
                if isinstance(first_val, int):
                    converted = {}
                    for cls, count in data.items():
                        status = "Admissions Open"
                        if count == 0:
                            status = "House Full"
                        elif count <= 5:
                            status = "Seats Filling Fast"
                        converted[cls] = { "availableSeats": count, "status": status }
                    with open(SEATS_FILE, "w") as f:
                        json.dump(converted, f, indent=2)
                    return converted
                return data
        except Exception:
            with open(SEATS_FILE, "w") as f:
                json.dump(DEFAULT_SEATS_MAP, f, indent=2)
            return DEFAULT_SEATS_MAP

def save_seats(seats):
    with file_lock:
        with open(SEATS_FILE, "w") as f:
            json.dump(seats, f, indent=2)

ADMISSIONS_FILE = os.path.join(BASE_DIR, "admissions.json")

def load_admissions():
    with file_lock:
        if not os.path.exists(ADMISSIONS_FILE):
            initial_admissions = [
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
                    "status": "Pending Review"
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
                    "status": "Pending Review"
                }
            ]
            with open(ADMISSIONS_FILE, "w") as f:
                json.dump(initial_admissions, f, indent=2)
            return initial_admissions
        try:
            with open(ADMISSIONS_FILE, "r") as f:
                return json.load(f)
        except Exception:
            return []

def save_admissions(admissions):
    with file_lock:
        with open(ADMISSIONS_FILE, "w") as f:
            json.dump(admissions, f, indent=2)

def append_admission_to_docx(data):
    if not docx:
        print("Warning: python-docx not installed, skipping DOCX save.")
        return

    with file_lock:
        doc_exists = os.path.exists(DOCX_FILE)
        if doc_exists:
            try:
                doc = docx.Document(DOCX_FILE)
            except Exception:
                # If file is corrupted or unreadable, create a new one
                doc = docx.Document()
                doc.add_heading("Vijaya Bharathi School - Admissions 2026", 0)
                doc_exists = False
        else:
            doc = docx.Document()
            doc.add_heading("Vijaya Bharathi School - Admissions 2026", 0)

        # Find or create table
        table = None
        if doc_exists and len(doc.tables) > 0:
            table = doc.tables[0]
        else:
            # Create a table with 7 columns
            table = doc.add_table(rows=1, cols=7)
            hdr_cells = table.rows[0].cells
            hdr_cells[0].text = "Date/Time"
            hdr_cells[1].text = "Student Name"
            hdr_cells[2].text = "Parent Name"
            hdr_cells[3].text = "Phone Number"
            hdr_cells[4].text = "Class Applied"
            hdr_cells[5].text = "Email"
            hdr_cells[6].text = "Address"

            # Stylize header (optional, simple bolding)
            for cell in hdr_cells:
                for paragraph in cell.paragraphs:
                    for run in paragraph.runs:
                        run.font.bold = True

        # Append row
        row_cells = table.add_row().cells
        row_cells[0].text = datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        row_cells[1].text = str(data.get("studentName", ""))
        row_cells[2].text = str(data.get("parentName", ""))
        row_cells[3].text = str(data.get("parentPhone", ""))
        row_cells[4].text = str(data.get("className", ""))
        row_cells[5].text = str(data.get("email", ""))
        row_cells[6].text = str(data.get("address", ""))

        doc.save(DOCX_FILE)

@app.route("/api/seats/check", methods=["GET"])
def check_seats():
    grade = request.args.get("class")
    track = request.args.get("track", "General")
    
    if not grade:
        return jsonify({"error": "Missing class parameter"}), 400
        
    if grade not in VALID_CLASSES:
        return jsonify({"error": f"Invalid class name: {grade}"}), 400

    seats = load_seats()
    class_config = seats.get(grade, { "availableSeats": 0, "status": "House Full" })
    standard_available = class_config.get("availableSeats", 0)
    
    if standard_available <= 0:
        return jsonify({"available": False, "seats_left": 0})
        
    if track == "IIT_FOUNDATION":
        settings = load_settings()
        iit_map = settings.get("iit_seats", {})
        class_iit = iit_map.get(grade, { "total": 10, "allocated": 0 })
        total_iit = class_iit.get("total", 10)
        allocated_iit = class_iit.get("allocated", 0)
        iit_available = max(0, total_iit - allocated_iit)
        
        if iit_available <= 0:
            return jsonify({"available": False, "seats_left": 0})
        
        return jsonify({"available": True, "seats_left": min(standard_available, iit_available)})
        
    return jsonify({"available": True, "seats_left": standard_available})

# API Routes
@app.route("/api/seats", methods=["GET"])
def get_seats():
    seats = load_seats()
    return jsonify(seats)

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

    # 1. Operational Check Sequence: Verify seat availability first
    seats = load_seats()
    class_config = seats.get(grade, { "availableSeats": 0, "status": "House Full" })
    current_count = class_config.get("availableSeats", 0)

    if current_count <= 0:
        return jsonify({"error": f"Admissions Closed: No seats available in {grade}"}), 400

    # 2. Operational Check Sequence: Verify IIT seat cap if stream is IIT_FOUNDATION
    if stream == "IIT_FOUNDATION":
        settings = load_settings()
        iit_map = settings.get("iit_seats", {})
        class_iit = iit_map.get(grade, { "total": 10, "allocated": 0 })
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
        
    seats[grade] = { "availableSeats": new_count, "status": new_status }
    save_seats(seats)

    # Save to DOCX
    append_admission_to_docx({
        "studentName": student_name,
        "parentName": guardian_name,
        "parentPhone": phone,
        "className": grade,
        "email": email,
        "address": address
    })

    # Save to admissions.json
    admissions = load_admissions()
    new_record = {
        "id": f"adm_{int(datetime.datetime.now().timestamp() * 1000)}",
        "studentName": student_name,
        "guardianName": guardian_name,
        "phone": phone,
        "grade": grade,
        "submissionDate": datetime.datetime.utcnow().isoformat() + "Z",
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
        "previousSchool": previous_school
    }
    admissions.insert(0, new_record)
    save_admissions(admissions)

    return jsonify({
        "success": True,
        "message": f"Admission form submitted successfully for {student_name} in {grade}.",
        "seats": seats
    })

@app.route("/api/admin/update-seats", methods=["POST"])
def update_seats():
    data = request.json or {}
    class_name = data.get("className")
    seats_count = data.get("seats")
    status = data.get("status")
    password = request.headers.get("X-Admin-Password") or data.get("adminPassword")

    # Basic Admin Password Check
    is_authorized = False
    if password == ADMIN_PASSWORD:
        is_authorized = True
    else:
        auth_ok, _ = verify_auth_token()
        if auth_ok:
            is_authorized = True

    if not is_authorized:
        return jsonify({"error": "Unauthorized"}), 401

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

    seats[class_name] = { "availableSeats": seats_count, "status": status }
    save_seats(seats)

    return jsonify({
        "success": True,
        "message": f"Updated {class_name} to {seats_count} seats.",
        "seats": seats
    })

@app.route("/api/admin/admissions", methods=["GET"])
def get_admissions():
    is_authorized, _ = verify_auth_token()
    if not is_authorized:
        password = request.args.get("adminPassword")
        if password != ADMIN_PASSWORD:
            return jsonify({"error": "Unauthorized"}), 401

    admissions = load_admissions()
    return jsonify(admissions)

@app.route("/api/admin/update-admission-status", methods=["POST"])
def update_admission_status_route():
    is_authorized, _ = verify_auth_token()
    if not is_authorized:
        password = request.headers.get("X-Admin-Password") or (request.json or {}).get("adminPassword")
        if password != ADMIN_PASSWORD:
            return jsonify({"error": "Unauthorized"}), 401

    data = request.json or {}
    admission_id = data.get("id")
    new_status = data.get("status")

    if not admission_id or not new_status:
        return jsonify({"error": "Missing id or status"}), 400

    admissions = load_admissions()
    updated = False
    for adm in admissions:
        if adm["id"] == admission_id:
            old_status = adm.get("status", "Pending Review")
            if old_status != new_status:
                if adm.get("stream") == "IIT_FOUNDATION":
                    grade = adm.get("grade")
                    if new_status == "Approved" and old_status != "Approved":
                        settings = load_settings()
                        iit_map = settings.setdefault("iit_seats", {})
                        class_iit = iit_map.setdefault(grade, { "total": 10, "allocated": 0 })
                        total = class_iit.get("total", 10)
                        allocated = class_iit.get("allocated", 0)
                        if allocated >= total:
                            return jsonify({"error": f"Cannot approve: IIT Foundation track seats are full for {grade}"}), 400
                        class_iit["allocated"] = allocated + 1
                        save_settings(settings)
                    elif old_status == "Approved" and new_status != "Approved":
                        settings = load_settings()
                        iit_map = settings.setdefault("iit_seats", {})
                        class_iit = iit_map.setdefault(grade, { "total": 10, "allocated": 0 })
                        allocated = class_iit.get("allocated", 0)
                        class_iit["allocated"] = max(0, allocated - 1)
                        save_settings(settings)
            
            adm["status"] = new_status
            updated = True
            break

    if updated:
        save_admissions(admissions)
        return jsonify({"success": True, "message": f"Updated admission {admission_id} to {new_status}."})
    else:
        return jsonify({"error": "Admission record not found"}), 404

@app.route("/api/admin/delete-admission", methods=["POST"])
def delete_admission_route():
    is_authorized, _ = verify_auth_token()
    if not is_authorized:
        password = request.headers.get("X-Admin-Password") or (request.json or {}).get("adminPassword")
        if password != ADMIN_PASSWORD:
            return jsonify({"error": "Unauthorized"}), 401

    data = request.json or {}
    admission_id = data.get("id")

    if not admission_id:
        return jsonify({"error": "Missing id"}), 400

    admissions = load_admissions()
    initial_length = len(admissions)
    target_adm = next((adm for adm in admissions if adm["id"] == admission_id), None)

    if target_adm:
        if target_adm.get("stream") == "IIT_FOUNDATION" and target_adm.get("status") == "Approved":
            grade = target_adm.get("grade")
            settings = load_settings()
            iit_map = settings.setdefault("iit_seats", {})
            class_iit = iit_map.setdefault(grade, { "total": 10, "allocated": 0 })
            allocated = class_iit.get("allocated", 0)
            class_iit["allocated"] = max(0, allocated - 1)
            save_settings(settings)

        admissions = [adm for adm in admissions if adm["id"] != admission_id]
        save_admissions(admissions)
        return jsonify({"success": True, "message": f"Deleted admission {admission_id}."})
    else:
        return jsonify({"error": "Admission record not found"}), 404

def verify_auth_token():
    auth_header = request.headers.get("Authorization")
    if not auth_header or not auth_header.startswith("Bearer "):
        return False, "Missing or invalid Authorization header"
    
    token = auth_header.split("Bearer ")[1]
    
    # Sandbox testing fallback
    if token == "mock-admin-token":
        return True, "mock-admin-user"
        
    try:
        decoded_token = auth.verify_id_token(token)
        return True, decoded_token
    except Exception as e:
        return False, f"Token verification failed: {str(e)}"

@app.route("/api/admin/chat-config", methods=["GET", "POST"])
def chat_config():
    is_authorized, result = verify_auth_token()
    if not is_authorized:
        return jsonify({"error": f"Unauthorized: {result}"}), 401
        
    if request.method == "GET":
        website_data_path = os.path.join(BASE_DIR, "website_data.json")
        website_data_content = ""
        if os.path.exists(website_data_path):
            with open(website_data_path, "r", encoding="utf-8") as f:
                website_data_content = f.read()
                
        settings = load_settings()
        return jsonify({
            "website_data": website_data_content,
            "api_key": settings.get("GEMINI_API_KEY", "")
        })
        
    elif request.method == "POST":
        data = request.json or {}
        new_website_data = data.get("website_data")
        new_api_key = data.get("api_key")
        
        if new_website_data is not None:
            website_data_path = os.path.join(BASE_DIR, "website_data.json")
            with open(website_data_path, "w", encoding="utf-8") as f:
                f.write(new_website_data)
                
        if new_api_key is not None:
            settings = load_settings()
            settings["GEMINI_API_KEY"] = new_api_key
            save_settings(settings)
            
        return jsonify({"success": True, "message": "Chatbot configuration updated successfully."})

@app.route("/api/chat", methods=["POST"])
def chat():
    data = request.json or {}
    message = data.get("message", "")
    
    if not message:
        return jsonify({"error": "Message is required"}), 400

    settings = load_settings()
    api_key = settings.get("GEMINI_API_KEY") or os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY")
    
    if not api_key or not genai:
        return jsonify({"error": "Gemini API integration is currently offline due to configuration"}), 503

    try:
        # Load website_data.json content dynamically
        website_data_path = os.path.join(BASE_DIR, "website_data.json")
        website_context = ""
        if os.path.exists(website_data_path):
            with open(website_data_path, "r", encoding="utf-8") as f:
                website_context = f.read()

        genai.configure(api_key=api_key)
        
        # Define strict system instruction with website data
        system_instruction = (
            "You are the official AI guide for Vijaya Bharathi High School. Your only source of truth is the provided website data.\n"
            "- If the user's question can be answered using the website data, provide a clear and polite answer.\n"
            "- If the user asks for a date, event, fee, or detail that is NOT explicitly mentioned in the website data, do not attempt to guess. "
            "Instead, immediately output this exact message: 'That information is not available on the website. Please contact the school office directly at +91 8571 223047 for assistance.'\n\n"
            "Official Website Data:\n"
            f"{website_context}"
        )

        model = genai.GenerativeModel(
            model_name="gemini-2.5-flash",
            system_instruction=system_instruction
        )
        
        response = model.generate_content(
            contents=message,
            generation_config={"max_output_tokens": 300}
        )
        return jsonify({"response": response.text})
    except Exception as e:
        print(f"Gemini API Error: {e}")
        return jsonify({"error": "Failed to communicate with Gemini API"}), 502

@app.route("/api/admin/download-admissions", methods=["GET"])
def download_admissions():
    password = request.args.get("adminPassword") or request.headers.get("X-Admin-Password")
    if password != ADMIN_PASSWORD:
        return jsonify({"error": "Unauthorized"}), 401

    if not os.path.exists(DOCX_FILE):
        return jsonify({"error": "No admissions registered yet. Please submit an admission form first."}), 404

    return send_file(DOCX_FILE, as_attachment=True, download_name="Admissions_2026.docx")

CONTACT_MESSAGES_FILE = os.path.join(BASE_DIR, "contact_messages.json")

def load_contact_messages():
    with file_lock:
        if not os.path.exists(CONTACT_MESSAGES_FILE):
            initial_messages = [
                {
                    "id": "msg_001",
                    "name": "Kiran Kumar",
                    "email": "kiran@gmail.com",
                    "phone": "+91 9988776655",
                    "subject": "Admission Fees Inquiry",
                    "message": "Could you please share the fee structure for Class 5 admission for the academic year 2026?",
                    "timestamp": "2026-05-30T10:00:00Z"
                },
                {
                    "id": "msg_002",
                    "name": "Saritha Reddy",
                    "email": "saritha@outlook.com",
                    "phone": "+91 9876543210",
                    "subject": "School Transport Route",
                    "message": "Does the school bus route cover the Kadiri Road area? Please let me know.",
                    "timestamp": "2026-05-29T15:30:00Z"
                }
            ]
            with open(CONTACT_MESSAGES_FILE, "w") as f:
                json.dump(initial_messages, f, indent=2)
            return initial_messages
        try:
            with open(CONTACT_MESSAGES_FILE, "r") as f:
                return json.load(f)
        except Exception:
            return []

def save_contact_messages(messages):
    with file_lock:
        with open(CONTACT_MESSAGES_FILE, "w") as f:
            json.dump(messages, f, indent=2)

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

    messages = load_contact_messages()
    new_message = {
        "id": f"msg_{int(datetime.datetime.now().timestamp() * 1000)}",
        "name": name,
        "email": email,
        "phone": phone,
        "subject": subject,
        "message": message,
        "timestamp": datetime.datetime.utcnow().isoformat() + "Z"
    }
    messages.append(new_message)
    save_contact_messages(messages)

    return jsonify({"success": True, "message": "Message sent successfully."})

@app.route("/api/admin/messages", methods=["GET"])
def get_contact_messages():
    is_authorized, result = verify_auth_token()
    if not is_authorized:
        return jsonify({"error": f"Unauthorized: {result}"}), 401
    messages = load_contact_messages()
    # Sort messages desc by timestamp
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

    messages = load_contact_messages()
    initial_len = len(messages)
    messages = [m for m in messages if m["id"] != message_id]

    if len(messages) < initial_len:
        save_contact_messages(messages)
        return jsonify({"success": True, "message": f"Deleted message {message_id}."})
    else:
        return jsonify({"error": "Message not found"}), 404

@app.route("/api/settings", methods=["GET"])
def public_settings():
    settings = load_settings()
    return jsonify({
        "approvePublicGalleryPosts": settings.get("approvePublicGalleryPosts", True)
    })

@app.route("/api/admin/settings", methods=["GET", "POST"])
def admin_settings():
    is_authorized, result = verify_auth_token()
    if not is_authorized:
        return jsonify({"error": f"Unauthorized: {result}"}), 401
        
    if request.method == "GET":
        settings = load_settings()
        return jsonify({
            "approvePublicGalleryPosts": settings.get("approvePublicGalleryPosts", True)
        })
        
    elif request.method == "POST":
        data = request.json or {}
        approve_public_gallery_posts = data.get("approvePublicGalleryPosts", True)
        
        settings = load_settings()
        settings["approvePublicGalleryPosts"] = approve_public_gallery_posts
        save_settings(settings)
        
        return jsonify({"success": True, "message": "App settings updated successfully."})

@app.route("/api/settings/iit-seats", methods=["GET", "PUT"])
def iit_seats_settings():
    if request.method == "GET":
        settings = load_settings()
        return jsonify(settings.get("iit_seats", {
            "Class 6": { "total": 10, "allocated": 0 },
            "Class 7": { "total": 10, "allocated": 0 },
            "Class 8": { "total": 10, "allocated": 0 },
            "Class 9": { "total": 10, "allocated": 0 }
        }))
    elif request.method == "PUT":
        is_authorized = False
        password = request.headers.get("X-Admin-Password") or (request.json or {}).get("adminPassword")
        if password == ADMIN_PASSWORD:
            is_authorized = True
        else:
            auth_ok, _ = verify_auth_token()
            if auth_ok:
                is_authorized = True

        if not is_authorized:
            return jsonify({"error": "Unauthorized"}), 401

        data = request.json or {}
        class_name = data.get("className")
        if not class_name:
            return jsonify({"error": "Missing className"}), 400

        settings = load_settings()
        iit_map = settings.setdefault("iit_seats", {})
        class_iit = iit_map.setdefault(class_name, { "total": 10, "allocated": 0 })

        if "total" in data:
            try:
                class_iit["total"] = int(data["total"])
            except ValueError:
                return jsonify({"error": "Invalid total value"}), 400

        if "allocated" in data:
            try:
                class_iit["allocated"] = int(data["allocated"])
            except ValueError:
                return jsonify({"error": "Invalid allocated value"}), 400

        save_settings(settings)
        return jsonify({
            "success": True,
            "className": class_name,
            "total": class_iit["total"],
            "allocated": class_iit["allocated"]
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
            
        memories_path = os.path.join(BASE_DIR, "gallery_memories.json")
        memories = []
        with file_lock:
            if os.path.exists(memories_path):
                try:
                    with open(memories_path, "r", encoding="utf-8") as f:
                        memories = json.load(f)
                except Exception:
                    memories = []
            
            new_memory = {
                "id": data.get("id") or f"mem_{int(datetime.datetime.now().timestamp() * 1000)}",
                "name": name,
                "fullName": name,
                "relationship": data.get("relationship") or data.get("relationshipOrBatch") or "",
                "relationshipOrBatch": data.get("relationshipOrBatch") or data.get("relationship") or "",
                "text": text,
                "memoryProse": text,
                "image": data.get("image") or data.get("photoUrl") or "",
                "photoUrl": data.get("photoUrl") or data.get("image") or "",
                "status": data.get("status") or "pending",
                "submissionDate": datetime.datetime.now().isoformat()
            }
            memories.append(new_memory)
            
            with open(memories_path, "w", encoding="utf-8") as f:
                json.dump(memories, f, indent=2)
                
        return jsonify({"success": True, "message": "Memory submitted successfully.", "memory": new_memory})
    except Exception as e:
        return jsonify({"error": str(e)}), 500

@app.route("/api/memories/pending", methods=["GET"])
def get_pending_memories():
    try:
        memories_path = os.path.join(BASE_DIR, "gallery_memories.json")
        memories = []
        if os.path.exists(memories_path):
            try:
                with open(memories_path, "r", encoding="utf-8") as f:
                    memories = json.load(f)
            except Exception:
                memories = []
        
        pending = [m for m in memories if m.get("status", "").lower() == "pending"]
        return jsonify(pending)
    except Exception as e:
        return jsonify({"error": str(e)}), 500

@app.route("/api/memories/approved", methods=["GET"])
def get_approved_memories():
    try:
        memories_path = os.path.join(BASE_DIR, "gallery_memories.json")
        memories = []
        if os.path.exists(memories_path):
            try:
                with open(memories_path, "r", encoding="utf-8") as f:
                    memories = json.load(f)
            except Exception:
                memories = []
        
        approved = [m for m in memories if m.get("status", "").lower() == "approved"]
        return jsonify(approved)
    except Exception as e:
        return jsonify({"error": str(e)}), 500

@app.route("/api/memories/<string:memory_id>", methods=["PUT"])
def update_memory_status(memory_id):
    try:
        data = request.json or {}
        new_status = data.get("status")
        if not new_status:
            return jsonify({"error": "Status is required"}), 400
            
        memories_path = os.path.join(BASE_DIR, "gallery_memories.json")
        memories = []
        updated = False
        with file_lock:
            if os.path.exists(memories_path):
                try:
                    with open(memories_path, "r", encoding="utf-8") as f:
                        memories = json.load(f)
                except Exception:
                    memories = []
                    
            for m in memories:
                if m.get("id") == memory_id:
                    m["status"] = new_status
                    updated = True
                    break
                    
            if updated:
                with open(memories_path, "w", encoding="utf-8") as f:
                    json.dump(memories, f, indent=2)
                return jsonify({"success": True, "message": f"Memory {memory_id} updated to {new_status}."})
            else:
                return jsonify({"error": "Memory not found"}), 404
    except Exception as e:
        return jsonify({"error": str(e)}), 500

@app.route("/api/memories/<string:memory_id>", methods=["DELETE"])
def delete_memory(memory_id):
    try:
        memories_path = os.path.join(BASE_DIR, "gallery_memories.json")
        memories = []
        deleted = False
        with file_lock:
            if os.path.exists(memories_path):
                try:
                    with open(memories_path, "r", encoding="utf-8") as f:
                        memories = json.load(f)
                except Exception:
                    memories = []
                    
            new_memories = [m for m in memories if m.get("id") != memory_id]
            if len(new_memories) < len(memories):
                deleted = True
                with open(memories_path, "w", encoding="utf-8") as f:
                    json.dump(new_memories, f, indent=2)
                    
            if deleted:
                return jsonify({"success": True, "message": f"Memory {memory_id} deleted."})
            else:
                return jsonify({"error": "Memory not found"}), 404
    except Exception as e:
        return jsonify({"error": str(e)}), 500

@app.route("/download-apk", methods=["GET"])
def download_apk():
    apk_path = os.path.join(os.path.dirname(BASE_DIR), "mobile_app", "Vijaya_Bharathi_Admin.apk")
    if os.path.exists(apk_path):
        return send_file(apk_path, as_attachment=True, download_name="Vijaya_Bharathi_Admin.apk")
    return jsonify({"error": "APK file not found"}), 404

if __name__ == "__main__":
    # Ensure seats are loaded/initialized
    load_seats()
    
    port = int(os.environ.get("PORT", 8000))
    app.run(host="0.0.0.0", port=port, debug=True)
