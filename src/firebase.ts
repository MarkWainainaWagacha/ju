import { initializeApp } from 'firebase/app';
import { 
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  collection, 
  doc, 
  setDoc, 
  addDoc, 
  getDocs, 
  getDoc, 
  updateDoc, 
  query, 
  where, 
  orderBy, 
  onSnapshot,
  Timestamp,
  serverTimestamp,
  writeBatch
} from 'firebase/firestore';

const firebaseConfig = {
  apiKey: "AIzaSyCCwtytjjpXwxgPbJsUWs4hQvhdJZJILB4",
  authDomain: "strathmore-attendance.firebaseapp.com",
  projectId: "strathmore-attendance",
  storageBucket: "strathmore-attendance.firebasestorage.app",
  messagingSenderId: "402497576866",
  appId: "1:402497576866:web:96f0e7ce50af906611dcfb"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);

// Firestore with a persistent on-device cache (IndexedDB).
// - App opens instantly from the cache, even with no signal at all.
// - Writes (check-ins etc.) are queued on the phone and uploaded automatically
//   as soon as ANY connection (2G/3G/4G/5G/WiFi) comes back.
// - Auto long-polling fallback keeps Firestore working on flaky mobile networks
//   where WebSockets/streaming get blocked or stall.
export const db = initializeFirestore(app, {
  localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
  experimentalAutoDetectLongPolling: true,
});

import { getAuth } from 'firebase/auth';
export const auth = getAuth(app);

// Data Types
export interface Course {
  id: string;
  code: string;
  name: string;
  lecturer: string;
  schedule: string;
  studentCount: number;
  createdAt: any;
}

export interface AttendanceSession {
  id: string;
  courseId: string;
  courseCode: string;
  courseName: string;
  status: 'active' | 'completed';
  beaconId: string;
  pin: string;
  room: string;
  createdAt: any;
  expiresAt: any;
  studentCount: number;
  /** Rotating token shown inside the lecturer's QR code (see qr.ts). */
  qrToken?: string;
  prevQrToken?: string;
}

export interface CheckIn {
  id: string;
  sessionId: string;
  courseId: string;
  studentId: string;
  studentName: string;
  studentEmail: string;
  timestamp: any;
  distance: number;
  rssi: number;
  deviceInfo: string;
  /** How the student joined the class. Older records have no value (= Bluetooth). */
  method?: 'ble' | 'qr';
}

export interface AppUser {
  uid: string;
  email: string;
  name: string;
  role: 'lecturer' | 'student';
  createdAt: any;
}

// Collections references
export const coursesCol = collection(db, 'courses');
export const sessionsCol = collection(db, 'sessions');
export const checkinsCol = collection(db, 'checkins');
export const usersCol = collection(db, 'users');

// Helper to seed database if empty
export async function seedDatabaseIfEmpty() {
  // Only ever attempt once per device; never re-read the whole collection on launch.
  try {
    if (localStorage.getItem('ar_seeded') === '1') return;
    localStorage.setItem('ar_seeded', '1');
  } catch { /* ignore */ }
  try {
    {
      console.log('Seeding initial data...');
      const batch = writeBatch(db);

      const initialCourses: Omit<Course, 'createdAt'>[] = [
        {
          id: 'course_cs101',
          code: 'CS101',
          name: 'Mobile Application Development',
          lecturer: 'Dr. Mark Wainaina',
          schedule: 'Mon & Wed 10:00 AM',
          studentCount: 24,
        },
        {
          id: 'course_cs204',
          code: 'CS204',
          name: 'Distributed Database Systems',
          lecturer: 'Prof. Alice Kamau',
          schedule: 'Tue & Thu 2:00 PM',
          studentCount: 18,
        },
        {
          id: 'course_math301',
          code: 'MATH301',
          name: 'Applied Cryptography & Security',
          lecturer: 'Dr. Mark Wainaina',
          schedule: 'Fri 9:00 AM',
          studentCount: 30,
        },
      ];

      for (const course of initialCourses) {
        const docRef = doc(db, 'courses', course.id);
        batch.set(docRef, { ...course, createdAt: serverTimestamp() });
      }

      const students = [
        { id: 'std_01', name: 'John Doe', email: 'john.doe@university.edu', device: 'iPhone 14' },
        { id: 'std_02', name: 'Jane Smith', email: 'jane.smith@university.edu', device: 'Google Pixel 7' },
        { id: 'std_03', name: 'Alex Mwangi', email: 'alex.mwangi@university.edu', device: 'Samsung Galaxy S23' },
        { id: 'std_04', name: 'Sarah Connor', email: 'sarah.c@university.edu', device: 'iPhone 13' },
        { id: 'std_05', name: 'Kevin Mitnick', email: 'kevin.m@university.edu', device: 'OnePlus 11' },
        { id: 'std_06', name: 'David Beckham', email: 'david.b@university.edu', device: 'iPhone 15 Pro' },
        { id: 'std_07', name: 'Grace Hopper', email: 'grace.h@university.edu', device: 'iPad Pro' },
        { id: 'std_08', name: 'Alan Turing', email: 'alan.t@university.edu', device: 'Google Pixel 8' },
        { id: 'std_09', name: 'Ada Lovelace', email: 'ada.l@university.edu', device: 'iPhone 12' },
        { id: 'std_10', name: 'Michael Jordan', email: 'mj.23@university.edu', device: 'Samsung Z Fold' },
      ];

      const pastSessions = [
        { id: 'sess_cs101_1', courseId: 'course_cs101', code: 'CS101', name: 'Mobile Application Development', date: '2026-06-01T10:00:00Z', attendees: students.slice(0, 8) },
        { id: 'sess_cs101_2', courseId: 'course_cs101', code: 'CS101', name: 'Mobile Application Development', date: '2026-06-03T10:00:00Z', attendees: students.slice(1, 9) },
        { id: 'sess_cs101_3', courseId: 'course_cs101', code: 'CS101', name: 'Mobile Application Development', date: '2026-06-08T10:00:00Z', attendees: students.slice(0, 10) },
        { id: 'sess_cs101_4', courseId: 'course_cs101', code: 'CS101', name: 'Mobile Application Development', date: '2026-06-10T10:00:00Z', attendees: students.slice(2, 9) },
        { id: 'sess_cs101_5', courseId: 'course_cs101', code: 'CS101', name: 'Mobile Application Development', date: '2026-06-15T10:00:00Z', attendees: students.slice(0, 9) },
        { id: 'sess_cs101_6', courseId: 'course_cs101', code: 'CS101', name: 'Mobile Application Development', date: '2026-06-17T10:00:00Z', attendees: students.slice(1, 10) },
        { id: 'sess_cs204_1', courseId: 'course_cs204', code: 'CS204', name: 'Distributed Database Systems', date: '2026-06-02T14:00:00Z', attendees: students.slice(2, 7) },
        { id: 'sess_cs204_2', courseId: 'course_cs204', code: 'CS204', name: 'Distributed Database Systems', date: '2026-06-04T14:00:00Z', attendees: students.slice(1, 8) },
        { id: 'sess_cs204_3', courseId: 'course_cs204', code: 'CS204', name: 'Distributed Database Systems', date: '2026-06-09T14:00:00Z', attendees: students.slice(0, 8) },
        { id: 'sess_cs204_4', courseId: 'course_cs204', code: 'CS204', name: 'Distributed Database Systems', date: '2026-06-11T14:00:00Z', attendees: students.slice(1, 9) },
        { id: 'sess_cs204_5', courseId: 'course_cs204', code: 'CS204', name: 'Distributed Database Systems', date: '2026-06-16T14:00:00Z', attendees: students.slice(0, 7) },
        { id: 'sess_math301_1', courseId: 'course_math301', code: 'MATH301', name: 'Applied Cryptography & Security', date: '2026-06-05T09:00:00Z', attendees: students.slice(0, 9) },
        { id: 'sess_math301_2', courseId: 'course_math301', code: 'MATH301', name: 'Applied Cryptography & Security', date: '2026-06-12T09:00:00Z', attendees: students.slice(2, 10) },
        { id: 'sess_math301_3', courseId: 'course_math301', code: 'MATH301', name: 'Applied Cryptography & Security', date: '2026-06-19T09:00:00Z', attendees: students.slice(1, 9) },
        { id: 'sess_math301_4', courseId: 'course_math301', code: 'MATH301', name: 'Applied Cryptography & Security', date: '2026-06-26T09:00:00Z', attendees: students.slice(0, 10) },
      ];

      for (const ps of pastSessions) {
        const sessRef = doc(db, 'sessions', ps.id);
        const dateObj = new Date(ps.date);
        const expiresObj = new Date(dateObj.getTime() + 15 * 60 * 1000);

        batch.set(sessRef, {
          id: ps.id,
          courseId: ps.courseId,
          courseCode: ps.code,
          courseName: ps.name,
          status: 'completed',
          beaconId: `FDA50693-A4E2-4FB1-AFCF-${ps.id.toUpperCase()}`,
          pin: Math.floor(1000 + Math.random() * 9000).toString(),
          room: 'Room 304',
          createdAt: Timestamp.fromDate(dateObj),
          expiresAt: Timestamp.fromDate(expiresObj),
          studentCount: ps.attendees.length
        });

        for (const student of ps.attendees) {
          const checkinId = `checkin_${ps.id}_${student.id}`;
          const checkinRef = doc(db, 'checkins', checkinId);
          const checkinTime = new Date(dateObj.getTime() + Math.random() * 5 * 60 * 1000);
          const distance = parseFloat((0.5 + Math.random() * 4).toFixed(2));
          const rssi = -Math.floor(55 + Math.random() * 25);

          batch.set(checkinRef, {
            id: checkinId,
            sessionId: ps.id,
            courseId: ps.courseId,
            studentId: student.id,
            studentName: student.name,
            studentEmail: student.email,
            timestamp: Timestamp.fromDate(checkinTime),
            distance,
            rssi,
            deviceInfo: student.device
          });
        }
      }

      await batch.commit();
      console.log('Seeding completed successfully!');
    }
  } catch (err) {
    console.error('Error seeding database:', err);
  }
}
