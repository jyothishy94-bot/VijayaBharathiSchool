import { initializeApp, getApps, getApp } from "firebase/app";
import { getAuth, Auth } from "firebase/auth";
import { Capacitor } from "@capacitor/core";
import { 
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  collection, 
  doc, 
  onSnapshot, 
  setDoc, 
  query, 
  orderBy,
  addDoc,
  updateDoc,
  deleteDoc,
  Timestamp
} from "firebase/firestore";
import { getStorage, ref, uploadBytes, getDownloadURL } from "firebase/storage";

export interface StudentAdmission {
  id: string;
  referenceCode?: string;
  studentName: string;
  guardianName: string;
  phone: string;
  grade: string;
  submissionDate: string;
  photoUrl: string;
  birthDate: string;
  email?: string;
  address?: string;
  birthCertificateUrl?: string;
  aadhaarUrl?: string;
  transferCertificateUrl?: string;
  status?: "Pending Review" | "Approved" | "Re-upload Requested";
  stream?: string;
  fee?: string;
  previousSchool?: string;
}

export interface ClassSeatConfig {
  availableSeats: number;
  status: "Admissions Open" | "Seats Filling Fast" | "House Full";
}

export interface SchoolSeatsConfig {
  [className: string]: ClassSeatConfig;
}

// Read env variables
const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID
};

// Check if valid configuration is provided
export const isFirebaseConfigured = !!(
  firebaseConfig.apiKey &&
  firebaseConfig.projectId &&
  firebaseConfig.projectId !== "YOUR_PROJECT_ID"
);

// Initialize Firebase App & Firestore with Offline Persistence (Disk Caching)
let app;
let auth: Auth | null = null;
let db: any = null;
let storage: any = null;

if (isFirebaseConfigured) {
  try {
    app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApp();
    auth = getAuth(app);
    
    // Enable native Firestore offline persistence (disk caching)
    db = initializeFirestore(app, {
      localCache: persistentLocalCache({
        tabManager: persistentMultipleTabManager()
      })
    });
    
    storage = getStorage(app);
    console.log("Firebase & Firestore Offline Persistence initialized successfully.");
  } catch (error) {
    console.error("Failed to initialize Firebase:", error);
  }
} else {
  console.warn("Firebase credentials not configured. Falling back to local/localStorage mock database.");
}

export { auth, db, storage };

// --- Local Storage Fallback Database ---
const MOCK_ADMISSIONS_KEY = "vbhs_admin_mock_admissions";
const MOCK_SEATS_KEY = "vbhs_admin_mock_seats";

const DEFAULT_MOCK_ADMISSIONS: StudentAdmission[] = [
  {
    id: "adm_001",
    studentName: "Aditya Vardhan",
    guardianName: "Ramesh Babu",
    phone: "+91 98450 12345",
    grade: "Class 6",
    submissionDate: "2026-05-28T09:15:00Z",
    photoUrl: "/assets/images/student1.jpg",
    birthDate: "2014-11-05",
    email: "ramesh.b@gmail.com",
    address: "12-34-A, Nehru Bazar, Madanapalle",
    status: "Pending Review"
  },
  {
    id: "adm_002",
    studentName: "Meera Krishnan",
    guardianName: "Krishnan Nair",
    phone: "+91 94440 56789",
    grade: "Class 1",
    submissionDate: "2026-05-27T14:30:00Z",
    photoUrl: "/assets/images/student2.jpg",
    birthDate: "2020-04-10",
    email: "krishnan.nair@hotmail.com",
    address: "SF-4, Green Meadows, Kadiri Road, Madanapalle",
    status: "Pending Review"
  },
  {
    id: "adm_003",
    studentName: "Sai Teja Reddy",
    guardianName: "Chandra Shekhar Reddy",
    phone: "+91 88970 88221",
    grade: "Class 10",
    submissionDate: "2026-05-26T11:05:00Z",
    photoUrl: "/assets/images/student3.jpg",
    birthDate: "2011-01-30",
    email: "cs.reddy@yahoo.com",
    address: "Plot 88, Royal Enclave, Madanapalle",
    status: "Approved"
  }
];

export const VALID_CLASSES = [
  "LKG", "UKG", 
  "Class 1", "Class 2", "Class 3", "Class 4", "Class 5",
  "Class 6", "Class 7", "Class 8", "Class 9", "Class 10"
];

// Initialize row-by-row seat matrix defaults
export const DEFAULT_MOCK_SEATS: SchoolSeatsConfig = {
  "LKG": { availableSeats: 5, status: "Seats Filling Fast" },
  "UKG": { availableSeats: 0, status: "House Full" },
  "Class 1": { availableSeats: 20, status: "Admissions Open" },
  "Class 2": { availableSeats: 12, status: "Admissions Open" },
  "Class 3": { availableSeats: 8, status: "Admissions Open" },
  "Class 4": { availableSeats: 2, status: "Seats Filling Fast" },
  "Class 5": { availableSeats: 15, status: "Admissions Open" },
  "Class 6": { availableSeats: 10, status: "Admissions Open" },
  "Class 7": { availableSeats: 25, status: "Admissions Open" },
  "Class 8": { availableSeats: 3, status: "Seats Filling Fast" },
  "Class 9": { availableSeats: 0, status: "House Full" },
  "Class 10": { availableSeats: 0, status: "House Full" }
};

export interface ContactMessage {
  id: string;
  name: string;
  email?: string;
  phone: string;
  subject: string;
  message: string;
  timestamp: string;
}

const MOCK_MESSAGES_KEY = "vbhs_admin_mock_messages";

const DEFAULT_MOCK_MESSAGES: ContactMessage[] = [
  {
    id: "msg_001",
    name: "Kiran Kumar",
    email: "kiran@gmail.com",
    phone: "+91 9988776655",
    subject: "Admission Fees Inquiry",
    message: "Could you please share the fee structure for Class 5 admission for the academic year 2026?",
    timestamp: "2026-05-30T10:00:00Z"
  },
  {
    id: "msg_002",
    name: "Saritha Reddy",
    email: "saritha@outlook.com",
    phone: "+91 9876543210",
    subject: "School Transport Route",
    message: "Does the school bus route cover the Kadiri Road area? Please let me know.",
    timestamp: "2026-05-29T15:30:00Z"
  }
];

// Ensure initial local storage is set up
if (typeof window !== "undefined" && typeof localStorage !== "undefined") {
  if (!localStorage.getItem(MOCK_ADMISSIONS_KEY)) {
    localStorage.setItem(MOCK_ADMISSIONS_KEY, JSON.stringify(DEFAULT_MOCK_ADMISSIONS));
  }
  if (!localStorage.getItem(MOCK_SEATS_KEY)) {
    localStorage.setItem(MOCK_SEATS_KEY, JSON.stringify(DEFAULT_MOCK_SEATS));
  }
  if (!localStorage.getItem(MOCK_MESSAGES_KEY)) {
    localStorage.setItem(MOCK_MESSAGES_KEY, JSON.stringify(DEFAULT_MOCK_MESSAGES));
  }
}

// Helper to fire updates
const triggerStorageUpdate = (key: string) => {
  window.dispatchEvent(new CustomEvent(`localdb_${key}`));
};

// --- API Helper Implementations ---

const DEFAULT_CAPACITOR_ANDROID_API_BASE_URL = "https://vijayabharathischool-rkyr.vercel.app";

/**
 * Utility to resolve backend URL dynamically based on whether running in browser or native Capacitor APK
 */
export function getBackendUrl(path: string): string {
  const normalizedPath = path ? (path.startsWith("/") ? path : `/${path}`) : "";
  const envBaseUrl = (import.meta.env.VITE_API_BASE_URL || "").trim().replace(/\/+$/, "");

  if (Capacitor.isNativePlatform()) {
    let savedServerUrl = "";
    if (typeof window !== "undefined" && typeof localStorage !== "undefined") {
      savedServerUrl = (localStorage.getItem("vbhs_server_url") || "").trim().replace(/\/+$/, "");
    }
    const defaultNativeBase =
      Capacitor.getPlatform() === "android" ? DEFAULT_CAPACITOR_ANDROID_API_BASE_URL : "";
    const nativeBase = savedServerUrl || envBaseUrl || defaultNativeBase;
    return nativeBase ? `${nativeBase}${normalizedPath}` : normalizedPath;
  }

  return envBaseUrl ? `${envBaseUrl}${normalizedPath}` : normalizedPath;
}

export const ADMIN_PASSWORD_STORAGE_KEY = "vbhs_admin_password";
export const ADMIN_UNAUTHORIZED_EVENT = "vbhs_admin_unauthorized";
export const ADMIN_UNLOCKED_EVENT = "vbhs_admin_unlocked";

class AdminUnauthorizedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AdminUnauthorizedError";
  }
}

export function notifyAdminUnauthorized(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(ADMIN_UNAUTHORIZED_EVENT));
  }
}

export function getStoredAdminPassword(): string {
  if (typeof window === "undefined") return "";
  return (
    (typeof localStorage !== "undefined" && localStorage.getItem(ADMIN_PASSWORD_STORAGE_KEY)) ||
    (typeof sessionStorage !== "undefined" && sessionStorage.getItem(ADMIN_PASSWORD_STORAGE_KEY)) ||
    ""
  ).trim();
}

export function saveAdminPassword(password: string): void {
  const trimmed = password.trim();
  if (typeof window === "undefined") return;
  if (typeof localStorage !== "undefined") {
    if (trimmed) {
      localStorage.setItem(ADMIN_PASSWORD_STORAGE_KEY, trimmed);
    } else {
      localStorage.removeItem(ADMIN_PASSWORD_STORAGE_KEY);
    }
  }
  if (typeof sessionStorage !== "undefined") {
    if (trimmed) {
      sessionStorage.setItem(ADMIN_PASSWORD_STORAGE_KEY, trimmed);
    } else {
      sessionStorage.removeItem(ADMIN_PASSWORD_STORAGE_KEY);
    }
  }
}

export function clearAdminPassword(): void {
  saveAdminPassword("");
}

export async function verifyAdminPassword(password: string): Promise<boolean> {
  const trimmed = password.trim();
  if (!trimmed) return false;
  const response = await fetch(getBackendUrl("/api/admin/verify"), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Admin-Password": trimmed
    }
  });
  if (response.status === 401) {
    return false;
  }
  if (!response.ok) {
    throw new Error((await response.text()) || `Verification failed (${response.status})`);
  }
  const data = await response.json();
  if (data?.ok) {
    saveAdminPassword(trimmed);
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent(ADMIN_UNLOCKED_EVENT));
    }
    return true;
  }
  return false;
}

export async function throwIfAdminUnauthorized(response: Response): Promise<void> {
  if (response.status === 401) {
    notifyAdminUnauthorized();
    const errText = (await response.text()) || '{"error":"Unauthorized"}';
    throw new AdminUnauthorizedError(errText);
  }
}

/**
 * Build auth headers for admin API calls using a live Firebase ID token and/or stored admin password
 */
export async function getAdminAuthHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = {};

  if (isFirebaseConfigured && auth?.currentUser) {
    try {
      const token = await auth.currentUser.getIdToken();
      if (token) {
        headers["Authorization"] = `Bearer ${token}`;
      }
    } catch (e) {
      console.warn("Failed to obtain Firebase ID token:", e);
    }
  }

  const storedPassword = getStoredAdminPassword();
  if (storedPassword) {
    headers["X-Admin-Password"] = storedPassword;
  }

  if (typeof window !== "undefined" && typeof localStorage !== "undefined") {
    try {
      const erpToken = (localStorage.getItem("vbhs_erp_token") || "").trim();
      if (erpToken) {
        headers["X-ERP-Token"] = erpToken;
      }
    } catch {
      // Ignore storage read errors
    }
  }

  return headers;
}

/**
 * Uploads a document to Firebase Storage or falls back to Base64 in Sandbox mode
 */
export async function uploadDocumentFile(path: string, file: File): Promise<string> {
  if (isFirebaseConfigured && storage) {
    const storageRef = ref(storage, path);
    const snapshot = await uploadBytes(storageRef, file);
    return await getDownloadURL(snapshot.ref);
  } else {
    // Local / Sandbox mode: Convert to persistent Base64 Data URL
    console.log("Mock Storage Upload to:", path);
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        resolve(reader.result as string);
      };
      reader.readAsDataURL(file);
    });
  }
}

/**
 * Submit a new student admission application via backend POST /api/admissions
 * and return the canonical referenceCode generated by the server.
 */
export async function submitAdmissionForm(
  data: Omit<StudentAdmission, "id" | "referenceCode" | "submissionDate">
): Promise<{ referenceCode: string }> {
  const response = await fetch(getBackendUrl("/api/admissions"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data)
  });

  const responseText = await response.text();
  let parsed: any = null;
  try {
    parsed = responseText ? JSON.parse(responseText) : null;
  } catch (e) {}

  if (!response.ok) {
    throw new Error(parsed?.error || responseText || `Submission failed (${response.status})`);
  }

  const referenceCode = String(parsed?.referenceCode || parsed?.id || "").trim();
  if (!referenceCode) {
    throw new Error("Server did not return an admission reference code.");
  }

  return { referenceCode };
}

/**
 * Update admission application status
 */
export async function updateAdmissionStatus(id: string, status: "Pending Review" | "Approved" | "Re-upload Requested"): Promise<void> {
  if (isFirebaseConfigured && db) {
    const docRef = doc(db, "admissions", id);
    await updateDoc(docRef, { status });
  } else {
    try {
      const authHeaders = await getAdminAuthHeaders();
      const response = await fetch(getBackendUrl("/api/admin/update-admission-status"), {
        method: "POST",
        headers: { 
          "Content-Type": "application/json",
          ...authHeaders
        },
        body: JSON.stringify({ id, status })
      });
      if (response.ok) {
        return;
      }
      await throwIfAdminUnauthorized(response);
    } catch (e) {
      if (e instanceof AdminUnauthorizedError) throw e;
      console.warn("Backend status update failed, falling back to localStorage:", e);
    }

    const dataStr = localStorage.getItem(MOCK_ADMISSIONS_KEY) || "[]";
    try {
      const admissions = JSON.parse(dataStr) as StudentAdmission[];
      const index = admissions.findIndex(item => item.id === id);
      if (index !== -1) {
        admissions[index].status = status;
        localStorage.setItem(MOCK_ADMISSIONS_KEY, JSON.stringify(admissions));
        triggerStorageUpdate(MOCK_ADMISSIONS_KEY);
      }
    } catch (e) {}
  }
}

/**
 * Delete an admission application
 */
export async function deleteAdmissionApplication(id: string): Promise<void> {
  if (isFirebaseConfigured && db) {
    const docRef = doc(db, "admissions", id);
    await deleteDoc(docRef);
  } else {
    try {
      const authHeaders = await getAdminAuthHeaders();
      const response = await fetch(getBackendUrl("/api/admin/delete-admission"), {
        method: "POST",
        headers: { 
          "Content-Type": "application/json",
          ...authHeaders
        },
        body: JSON.stringify({ id })
      });
      if (response.ok) {
        return;
      }
      await throwIfAdminUnauthorized(response);
    } catch (e) {
      if (e instanceof AdminUnauthorizedError) throw e;
      console.warn("Backend admission deletion failed, falling back to localStorage:", e);
    }

    const dataStr = localStorage.getItem(MOCK_ADMISSIONS_KEY) || "[]";
    try {
      const admissions = JSON.parse(dataStr) as StudentAdmission[];
      const filtered = admissions.filter(item => item.id !== id);
      localStorage.setItem(MOCK_ADMISSIONS_KEY, JSON.stringify(filtered));
      triggerStorageUpdate(MOCK_ADMISSIONS_KEY);
    } catch (e) {}
  }
}

/**
 * Submit a new website contact message
 */
export async function submitContactMessage(data: Omit<ContactMessage, "id" | "timestamp">): Promise<void> {
  if (isFirebaseConfigured && db) {
    const messagesRef = collection(db, "contact_messages");
    await addDoc(messagesRef, {
      ...data,
      timestamp: new Date().toISOString()
    });
  } else {
    try {
      const response = await fetch(getBackendUrl("/api/contact"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data)
      });
      if (response.ok) {
        return;
      }
    } catch (e) {
      console.warn("Backend submit contact failed, falling back to localStorage:", e);
    }

    const dataStr = localStorage.getItem(MOCK_MESSAGES_KEY) || "[]";
    let messages: ContactMessage[] = [];
    try {
      messages = JSON.parse(dataStr);
    } catch (e) {}

    const newRecord: ContactMessage = {
      ...data,
      id: `msg_${Date.now()}`,
      timestamp: new Date().toISOString()
    };

    messages.push(newRecord);
    localStorage.setItem(MOCK_MESSAGES_KEY, JSON.stringify(messages));
    triggerStorageUpdate(MOCK_MESSAGES_KEY);
  }
}

/**
 * Subscribe to Website Messages List
 */
export function subscribeToContactMessages(callback: (messages: ContactMessage[]) => void): () => void {
  if (isFirebaseConfigured && db) {
    const messagesRef = collection(db, "contact_messages");
    const q = query(messagesRef, orderBy("timestamp", "desc"));
    
    return onSnapshot(q, (snapshot) => {
      const messagesList: ContactMessage[] = [];
      snapshot.forEach((doc) => {
        const data = doc.data();
        let ts = data.timestamp;
        if (ts instanceof Timestamp) {
          ts = ts.toDate().toISOString();
        } else if (ts && ts.seconds) {
          ts = new Date(ts.seconds * 1000).toISOString();
        }
        messagesList.push({
          id: doc.id,
          name: data.name || "",
          email: data.email || "",
          phone: data.phone || "",
          subject: data.subject || "",
          message: data.message || "",
          timestamp: ts || new Date().toISOString()
        });
      });
      callback(messagesList);
    }, (error) => {
      console.error("Firestore messages subscription error:", error);
    });
  } else {
    let active = true;
    const poll = async () => {
      try {
        const authHeaders = await getAdminAuthHeaders();
        const response = await fetch(getBackendUrl("/api/admin/messages"), {
          headers: authHeaders,
          cache: "no-store"
        });
        if (response.ok && active) {
          const data = await response.json();
          callback(data);
          localStorage.setItem(MOCK_MESSAGES_KEY, JSON.stringify(data));
          return;
        }
      } catch (e) {
        console.warn("Backend messages fetch failed, using local fallback:", e);
      }

      if (active) {
        const dataStr = localStorage.getItem(MOCK_MESSAGES_KEY) || "[]";
        try {
          const parsed = JSON.parse(dataStr) as ContactMessage[];
          const sorted = parsed.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
          callback(sorted);
        } catch (e) {
          callback([]);
        }
      }
    };

    poll();
    const interval = setInterval(poll, 2000);

    const handleUpdate = () => {
      poll();
    };
    window.addEventListener(`localdb_${MOCK_MESSAGES_KEY}`, handleUpdate);
    const handleStorageChange = (e: StorageEvent) => {
      if (e.key === MOCK_MESSAGES_KEY) {
        poll();
      }
    };
    window.addEventListener("storage", handleStorageChange);

    return () => {
      active = false;
      clearInterval(interval);
      window.removeEventListener(`localdb_${MOCK_MESSAGES_KEY}`, handleUpdate);
      window.removeEventListener("storage", handleStorageChange);
    };
  }
}

/**
 * Delete a contact message entry
 */
export async function deleteContactMessage(id: string): Promise<void> {
  if (isFirebaseConfigured && db) {
    const docRef = doc(db, "contact_messages", id);
    await deleteDoc(docRef);
  } else {
    try {
      const authHeaders = await getAdminAuthHeaders();
      const response = await fetch(getBackendUrl("/api/admin/delete-message"), {
        method: "POST",
        headers: { 
          "Content-Type": "application/json",
          ...authHeaders
        },
        body: JSON.stringify({ id })
      });
      if (response.ok) {
        return;
      }
      await throwIfAdminUnauthorized(response);
    } catch (e) {
      if (e instanceof AdminUnauthorizedError) throw e;
      console.warn("Backend message deletion failed, falling back to localStorage:", e);
    }

    const dataStr = localStorage.getItem(MOCK_MESSAGES_KEY) || "[]";
    try {
      const messages = JSON.parse(dataStr) as ContactMessage[];
      const filtered = messages.filter(item => item.id !== id);
      localStorage.setItem(MOCK_MESSAGES_KEY, JSON.stringify(filtered));
      triggerStorageUpdate(MOCK_MESSAGES_KEY);
    } catch (e) {}
  }
}

/**
 * Subscribe to Admissions List (Screen 1)
 */
export function subscribeToAdmissions(callback: (admissions: StudentAdmission[]) => void): () => void {
  if (isFirebaseConfigured && db) {
    const admissionsRef = collection(db, "admissions");
    const q = query(admissionsRef, orderBy("submissionDate", "desc"));
    
    return onSnapshot(q, (snapshot) => {
      const admissionsList: StudentAdmission[] = [];
      snapshot.forEach((doc) => {
        const data = doc.data();
        
        let subDate = data.submissionDate;
        if (subDate instanceof Timestamp) {
          subDate = subDate.toDate().toISOString();
        } else if (subDate && subDate.seconds) {
          subDate = new Date(subDate.seconds * 1000).toISOString();
        }
        
        admissionsList.push({
          id: doc.id,
          referenceCode: data.referenceCode || doc.id,
          studentName: data.studentName || "Unnamed Student",
          guardianName: data.guardianName || "",
          phone: data.phone || "",
          grade: data.grade || "",
          submissionDate: subDate || new Date().toISOString(),
          photoUrl: data.photoUrl || "",
          birthDate: data.birthDate || "",
          email: data.email || "",
          address: data.address || "",
          birthCertificateUrl: data.birthCertificateUrl || "",
          aadhaarUrl: data.aadhaarUrl || "",
          transferCertificateUrl: data.transferCertificateUrl || "",
          status: data.status || "Pending Review",
          stream: data.stream || "General",
          fee: data.fee || "",
          previousSchool: data.previousSchool || ""
        });
      });
      callback(admissionsList);
    }, (error) => {
      console.error("Firestore admissions subscription error:", error);
    });
  } else {
    let active = true;
    const poll = async () => {
      try {
        const authHeaders = await getAdminAuthHeaders();
        const response = await fetch(getBackendUrl("/api/admissions"), {
          headers: authHeaders,
          cache: "no-store"
        });
        if (response.ok && active) {
          const data = await response.json();
          const normalized = Array.isArray(data)
            ? data.map((item: StudentAdmission) => ({
                ...item,
                referenceCode: item.referenceCode || item.id
              }))
            : [];
          callback(normalized);
          localStorage.setItem(MOCK_ADMISSIONS_KEY, JSON.stringify(normalized));
          return;
        }
      } catch (e) {
        console.warn("Backend admissions fetch failed, using local fallback:", e);
      }

      if (active) {
        const dataStr = localStorage.getItem(MOCK_ADMISSIONS_KEY) || "[]";
        try {
          const parsed = JSON.parse(dataStr) as StudentAdmission[];
          const sorted = parsed.sort((a, b) => new Date(b.submissionDate).getTime() - new Date(a.submissionDate).getTime());
          callback(sorted);
        } catch (e) {
          callback([]);
        }
      }
    };

    poll();
    const interval = setInterval(poll, 2000);

    const handleUpdate = () => {
      poll();
    };
    window.addEventListener(`localdb_${MOCK_ADMISSIONS_KEY}`, handleUpdate);
    const handleStorageChange = (e: StorageEvent) => {
      if (e.key === MOCK_ADMISSIONS_KEY) {
        poll();
      }
    };
    window.addEventListener("storage", handleStorageChange);

    return () => {
      active = false;
      clearInterval(interval);
      window.removeEventListener(`localdb_${MOCK_ADMISSIONS_KEY}`, handleUpdate);
      window.removeEventListener("storage", handleStorageChange);
    };
  }
}

/**
 * Subscribe to row-by-row class seat configuration
 */
export function subscribeToSeatsMap(callback: (config: SchoolSeatsConfig) => void): () => void {
  if (isFirebaseConfigured && db) {
    const seatsDocRef = doc(db, "school_config", "seats");
    return onSnapshot(seatsDocRef, (docSnap) => {
      if (docSnap.exists()) {
        callback(docSnap.data() as SchoolSeatsConfig);
      } else {
        // Fallback default seats structure
        callback(DEFAULT_MOCK_SEATS);
      }
    }, (error) => {
      console.error("Firestore seats map subscription error:", error);
    });
  } else {
    let active = true;
    const poll = async () => {
      try {
        const response = await fetch(getBackendUrl("/api/seats"), {
          cache: "no-store"
        });
        if (response.ok && active) {
          const data = await response.json();
          callback(data);
          localStorage.setItem(MOCK_SEATS_KEY, JSON.stringify(data));
          return;
        }
      } catch (e) {
        console.warn("Backend seats fetch failed, using local fallback:", e);
      }

      if (active) {
        const seatsStr = localStorage.getItem(MOCK_SEATS_KEY);
        try {
          const parsed = seatsStr ? JSON.parse(seatsStr) : DEFAULT_MOCK_SEATS;
          callback(parsed);
        } catch (e) {
          callback(DEFAULT_MOCK_SEATS);
        }
      }
    };

    poll();
    const interval = setInterval(poll, 2000);

    const handleUpdate = () => {
      poll();
    };
    window.addEventListener(`localdb_${MOCK_SEATS_KEY}`, handleUpdate);
    const handleStorageChange = (e: StorageEvent) => {
      if (e.key === MOCK_SEATS_KEY) {
        poll();
      }
    };
    window.addEventListener("storage", handleStorageChange);

    return () => {
      active = false;
      clearInterval(interval);
      window.removeEventListener(`localdb_${MOCK_SEATS_KEY}`, handleUpdate);
      window.removeEventListener("storage", handleStorageChange);
    };
  }
}

/**
 * Backward compatible subscription for total/LKG seat count display
 */
export function subscribeToSeats(callback: (seats: number) => void): () => void {
  return subscribeToSeatsMap((config) => {
    // Map total available seats or specifically LKG seats depending on public view requirements
    const totalAvailable = Object.values(config).reduce((sum, cls) => sum + cls.availableSeats, 0);
    callback(totalAvailable);
  });
}

/**
 * Update available seats for a specific class row
 */
export async function updateClassSeats(
  className: string, 
  seats: number, 
  status: "Admissions Open" | "Seats Filling Fast" | "House Full"
): Promise<void> {
  if (isFirebaseConfigured && db) {
    const seatsDocRef = doc(db, "school_config", "seats");
    await setDoc(seatsDocRef, {
      [className]: { availableSeats: seats, status }
    }, { merge: true });
  } else {
    try {
      const authHeaders = await getAdminAuthHeaders();
      const response = await fetch(getBackendUrl("/api/admin/update-seats"), {
        method: "POST",
        headers: { 
          "Content-Type": "application/json",
          ...authHeaders
        },
        body: JSON.stringify({ className, seats, status })
      });
      if (response.ok) {
        return;
      }
      await throwIfAdminUnauthorized(response);
    } catch (e) {
      if (e instanceof AdminUnauthorizedError) throw e;
      console.warn("Backend update-seats failed, falling back to localStorage:", e);
    }

    const seatsStr = localStorage.getItem(MOCK_SEATS_KEY);
    let currentConfig = { ...DEFAULT_MOCK_SEATS };
    try {
      if (seatsStr) currentConfig = JSON.parse(seatsStr);
    } catch (e) {}
    
    currentConfig[className] = { availableSeats: seats, status };
    localStorage.setItem(MOCK_SEATS_KEY, JSON.stringify(currentConfig));
    triggerStorageUpdate(MOCK_SEATS_KEY);
  }
}

/**
 * Legacy single-value seat count updater (fallback logic)
 */
export async function updateLiveSeats(seats: number): Promise<void> {
  // Update LKG or propagate across general map
  await updateClassSeats("LKG", seats, seats === 0 ? "House Full" : seats < 5 ? "Seats Filling Fast" : "Admissions Open");
}

export const DEFAULT_ADMISSIONS_CLOSED_MESSAGE =
  "Admissions are currently closed. Please check back later or contact the school office.";

export interface AppSettings {
  approvePublicGalleryPosts: boolean;
  admissions_open?: boolean;
  admissions_closed_message?: string;
}

const DEFAULT_MOCK_SETTINGS: AppSettings = {
  approvePublicGalleryPosts: true,
  admissions_open: true,
  admissions_closed_message: DEFAULT_ADMISSIONS_CLOSED_MESSAGE
};

const MOCK_SETTINGS_KEY = "vbhs_admin_mock_settings";

export interface GalleryMemory {
  id: string;
  fullName: string;
  relationshipOrBatch: string;
  memoryProse: string;
  photoUrl: string;
  submissionDate: string;
  status: "Pending" | "Approved";
}

const MOCK_MEMORIES_KEY = "vbhs_admin_mock_memories";

if (typeof window !== "undefined" && typeof localStorage !== "undefined") {
  if (!localStorage.getItem(MOCK_SETTINGS_KEY)) {
    localStorage.setItem(MOCK_SETTINGS_KEY, JSON.stringify(DEFAULT_MOCK_SETTINGS));
  }
  if (!localStorage.getItem(MOCK_MEMORIES_KEY)) {
    localStorage.setItem(MOCK_MEMORIES_KEY, "[]");
  }
}

/**
 * Subscribe to global App Settings
 */
export function subscribeToAppSettings(callback: (settings: AppSettings) => void): () => void {
  if (isFirebaseConfigured && db) {
    const docRef = doc(db, "school_config", "settings");
    return onSnapshot(docRef, (docSnap) => {
      if (docSnap.exists()) {
        const raw = docSnap.data() as Partial<AppSettings>;
        callback({
          approvePublicGalleryPosts: raw.approvePublicGalleryPosts ?? true,
          admissions_open: raw.admissions_open ?? true,
          admissions_closed_message:
            raw.admissions_closed_message || DEFAULT_ADMISSIONS_CLOSED_MESSAGE
        });
      } else {
        callback(DEFAULT_MOCK_SETTINGS);
      }
    }, (error) => {
      console.error("Firestore app settings subscription error:", error);
    });
  } else {
    let active = true;
    const poll = async () => {
      try {
        const response = await fetch(getBackendUrl("/api/settings"), {
          cache: "no-store"
        });
        if (response.ok && active) {
          const data = await response.json();
          callback(data);
          localStorage.setItem(MOCK_SETTINGS_KEY, JSON.stringify(data));
          return;
        }
      } catch (e) {
        console.warn("Backend settings fetch failed, using local fallback:", e);
      }

      if (active) {
        const dataStr = localStorage.getItem(MOCK_SETTINGS_KEY);
        try {
          const parsed = dataStr ? JSON.parse(dataStr) : DEFAULT_MOCK_SETTINGS;
          callback(parsed);
        } catch (e) {
          callback(DEFAULT_MOCK_SETTINGS);
        }
      }
    };

    poll();
    const interval = setInterval(poll, 2000);

    const handleUpdate = () => {
      poll();
    };
    window.addEventListener(`localdb_${MOCK_SETTINGS_KEY}`, handleUpdate);
    const handleStorageChange = (e: StorageEvent) => {
      if (e.key === MOCK_SETTINGS_KEY) {
        poll();
      }
    };
    window.addEventListener("storage", handleStorageChange);

    return () => {
      active = false;
      clearInterval(interval);
      window.removeEventListener(`localdb_${MOCK_SETTINGS_KEY}`, handleUpdate);
      window.removeEventListener("storage", handleStorageChange);
    };
  }
}

/**
 * Update global App Settings
 */
export async function updateAppSettings(settings: AppSettings): Promise<void> {
  if (isFirebaseConfigured && db) {
    const docRef = doc(db, "school_config", "settings");
    await setDoc(docRef, settings, { merge: true });
  } else {
    try {
      const authHeaders = await getAdminAuthHeaders();
      const response = await fetch(getBackendUrl("/api/admin/settings"), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...authHeaders
        },
        body: JSON.stringify(settings)
      });
      if (response.ok) {
        return;
      }
      await throwIfAdminUnauthorized(response);
    } catch (e) {
      if (e instanceof AdminUnauthorizedError) throw e;
      console.warn("Backend settings update failed, falling back to localStorage:", e);
    }

    localStorage.setItem(MOCK_SETTINGS_KEY, JSON.stringify(settings));
    triggerStorageUpdate(MOCK_SETTINGS_KEY);
  }
}

/**
 * Fetch fresh global settings directly from GET /api/settings (no-store)
 */
export async function fetchPublicSettings(): Promise<AppSettings> {
  const response = await fetch(getBackendUrl("/api/settings"), {
    method: "GET",
    cache: "no-store"
  });
  if (!response.ok) {
    throw new Error(`Failed to fetch settings (${response.status})`);
  }
  const data = await response.json();
  return {
    approvePublicGalleryPosts: data.approvePublicGalleryPosts ?? true,
    admissions_open: data.admissions_open ?? true,
    admissions_closed_message:
      data.admissions_closed_message || DEFAULT_ADMISSIONS_CLOSED_MESSAGE
  };
}

/**
 * Toggle global admissions_open status via authenticated PUT /api/settings
 */
export async function updateAdmissionsOpenStatus(
  admissionsOpen: boolean,
  closedMessage?: string
): Promise<AppSettings> {
  const authHeaders = await getAdminAuthHeaders();
  const payload: { admissions_open: boolean; admissions_closed_message?: string } = {
    admissions_open: admissionsOpen
  };
  if (closedMessage !== undefined) {
    payload.admissions_closed_message = closedMessage;
  }

  const response = await fetch(getBackendUrl("/api/settings"), {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      ...authHeaders
    },
    body: JSON.stringify(payload)
  });

  if (!response.ok) {
    if (response.status === 401) {
      notifyAdminUnauthorized();
    }
    throw new Error((await response.text()) || "Failed to update admissions status");
  }

  const updated = await response.json();
  if (isFirebaseConfigured && db) {
    try {
      const docRef = doc(db, "school_config", "settings");
      await setDoc(docRef, payload, { merge: true });
    } catch (e) {
      console.warn("Firestore settings mirror update failed:", e);
    }
  }
  return {
    approvePublicGalleryPosts: updated.approvePublicGalleryPosts ?? true,
    admissions_open: updated.admissions_open ?? admissionsOpen,
    admissions_closed_message:
      updated.admissions_closed_message || DEFAULT_ADMISSIONS_CLOSED_MESSAGE
  };
}

/**
 * Submit a gallery memory post
 */
export async function submitGalleryMemory(data: Omit<GalleryMemory, "id" | "submissionDate" | "status">): Promise<void> {
  if (isFirebaseConfigured && db) {
    const docRef = collection(db, "gallery_memories");
    await addDoc(docRef, {
      ...data,
      submissionDate: new Date().toISOString(),
      status: "Pending"
    });
  } else {
    try {
      const response = await fetch(getBackendUrl("/api/submit-memory"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data)
      });
      if (response.ok) {
        return;
      }
    } catch (e) {
      console.warn("Backend submit-memory failed, using localStorage fallback:", e);
    }

    const dataStr = localStorage.getItem(MOCK_MEMORIES_KEY) || "[]";
    let memories: GalleryMemory[] = [];
    try {
      memories = JSON.parse(dataStr);
    } catch (e) {}

    const newRecord: GalleryMemory = {
      ...data,
      id: `mem_${Date.now()}`,
      submissionDate: new Date().toISOString(),
      status: "Pending"
    };

    memories.push(newRecord);
    localStorage.setItem(MOCK_MEMORIES_KEY, JSON.stringify(memories));
    triggerStorageUpdate(MOCK_MEMORIES_KEY);
  }
}

export interface IITClassConfig {
  total: number;
  allocated: number;
}

export interface SchoolIITSeatsConfig {
  [className: string]: IITClassConfig;
}

export type IITSeatsConfig = SchoolIITSeatsConfig;

export const DEFAULT_IIT_SEATS: SchoolIITSeatsConfig = {
  "Class 6": { total: 10, allocated: 0 },
  "Class 7": { total: 10, allocated: 0 },
  "Class 8": { total: 10, allocated: 0 },
  "Class 9": { total: 10, allocated: 0 }
};

export async function getIITSeatsConfig(): Promise<SchoolIITSeatsConfig> {
  try {
    const response = await fetch(getBackendUrl("/api/settings/iit-seats"), {
      method: "GET",
      headers: {
        "Content-Type": "application/json"
      },
      cache: "no-store"
    });
    if (response.ok) {
      return await response.json();
    }
  } catch (e) {
    console.warn("Failed to fetch IIT seats, fallback to defaults:", e);
  }
  return DEFAULT_IIT_SEATS;
}

export async function updateIITSeatsConfig(
  className: string,
  total: number,
  allocated?: number
): Promise<void> {
  const authHeaders = await getAdminAuthHeaders();
  const body: { className: string; total: number; allocated?: number } = {
    className,
    total
  };
  if (allocated !== undefined) {
    body.allocated = allocated;
  }
  const response = await fetch(getBackendUrl("/api/settings/iit-seats"), {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      ...authHeaders
    },
    body: JSON.stringify(body)
  });
  if (!response.ok) {
    if (response.status === 401) {
      notifyAdminUnauthorized();
    }
    throw new Error((await response.text()) || "Failed to update IIT seats");
  }
}

export interface SchoolNotice {
  id: string;
  category: string;
  title: string;
  content: string;
  description?: string;
  date: string;
  createdAt?: string;
}

export type NoticeInput = {
  category: string;
  title: string;
  description: string;
  date?: string;
};

async function handleNoticeAdminResponse<T>(response: Response, fallbackMsg: string): Promise<T> {
  if (!response.ok) {
    if (response.status === 401) {
      notifyAdminUnauthorized();
    }
    const text = await response.text();
    let msg = fallbackMsg;
    try {
      const parsed = text ? JSON.parse(text) : null;
      msg = parsed?.error || text || fallbackMsg;
    } catch {
      msg = text || fallbackMsg;
    }
    throw new Error(msg);
  }
  return (await response.json()) as T;
}

export async function fetchNotices(): Promise<SchoolNotice[]> {
  const response = await fetch(getBackendUrl("/api/notices"), {
    method: "GET",
    cache: "no-store"
  });
  if (!response.ok) {
    throw new Error(`Failed to fetch notices (${response.status})`);
  }
  const data = await response.json();
  return Array.isArray(data)
    ? data.map((item: any) => ({
        ...item,
        content: item.content || item.description || "",
        description: item.description || item.content || ""
      }))
    : [];
}

export async function createNotice(payload: NoticeInput): Promise<SchoolNotice> {
  const authHeaders = await getAdminAuthHeaders();
  const response = await fetch(getBackendUrl("/api/notices"), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...authHeaders
    },
    body: JSON.stringify(payload)
  });
  const data = await handleNoticeAdminResponse<{ notice: SchoolNotice }>(
    response,
    "Failed to create notice"
  );
  return data.notice;
}

export async function updateNotice(
  noticeId: string,
  payload: Partial<NoticeInput>
): Promise<SchoolNotice> {
  const authHeaders = await getAdminAuthHeaders();
  const response = await fetch(getBackendUrl(`/api/notices/${encodeURIComponent(noticeId)}`), {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      ...authHeaders
    },
    body: JSON.stringify(payload)
  });
  const data = await handleNoticeAdminResponse<{ notice: SchoolNotice }>(
    response,
    "Failed to update notice"
  );
  return data.notice;
}

export async function deleteNotice(noticeId: string): Promise<void> {
  const authHeaders = await getAdminAuthHeaders();
  const response = await fetch(getBackendUrl(`/api/notices/${encodeURIComponent(noticeId)}`), {
    method: "DELETE",
    headers: authHeaders
  });
  await handleNoticeAdminResponse<{ success: boolean }>(response, "Failed to delete notice");
}
