import { useState, useEffect, useMemo, useRef, FormEvent } from 'react';
import { 
  db, 
  coursesCol, 
  sessionsCol, 
  checkinsCol, 
  usersCol,
  seedDatabaseIfEmpty, 
  Course, 
  AttendanceSession, 
  CheckIn,
  AppUser,
  auth
} from './firebase';
import { 
  getDocs, 
  addDoc, 
  updateDoc, 
  setDoc,
  getDoc,
  getDocFromCache,
  doc, 
  onSnapshot, 
  query, 
  where, 
  orderBy, 
  limit,
  serverTimestamp, 
  Timestamp,
  deleteDoc
} from 'firebase/firestore';
import { 
  onAuthStateChanged, 
  signInWithEmailAndPassword, 
  createUserWithEmailAndPassword, 
  signOut, 
  sendPasswordResetEmail,
  User as FirebaseUser 
} from 'firebase/auth';
import { 
  Radar as RadarIcon, 
  Plus, 
  Search, 
  Users, 
  CheckCircle, 
  Calendar, 
  TrendingUp, 
  Sparkles, 
  Clock, 
  Smartphone, 
  Download, 
  LayoutDashboard, 
  BookOpen, 
  Award, 
  Wifi, 
  RefreshCw, 
  Sliders, 
  MapPin, 
  AlertCircle, 
  Check, 
  FileText, 
  ChevronRight, 
  Info,
  Shield,
  HelpCircle,
  TrendingDown,
  QrCode as QrCodeIcon,
  Bluetooth,
  UserSearch,
  Lock
} from 'lucide-react';
import {
  isNativeAndroid,
  generateBeaconUuid,
  startBroadcasting,
  stopBroadcasting,
  scanForBeacons,
  rssiToDistance,
} from './ble';
import QrCode from './QrCode';
import QrScanner from './QrScanner';
import { generateQrToken, buildQrPayload, parseQrPayload, QR_ROTATE_MS } from './qr';

export default function App() {
  // Initialization state
  const [courses, setCourses] = useState<Course[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeSessions, setActiveSessions] = useState<AttendanceSession[]>([]);
  
  // Current role & UI tabs
  const [role, setRole] = useState<'lecturer' | 'student'>(() => {
    return (localStorage.getItem('ar_role') as 'lecturer' | 'student') || 'lecturer';
  });
  const [lecturerTab, setLecturerTab] = useState<'dashboard' | 'sessions' | 'reports' | 'lookup'>('dashboard');
  
  // Lecturer State
  const [newCourseCode, setNewCourseCode] = useState('');
  const [newCourseName, setNewCourseName] = useState('');
  const [newCourseSchedule, setNewCourseSchedule] = useState('');
  const [newCourseStudents, setNewCourseStudents] = useState(25);
  const [isAddingCourse, setIsAddingCourse] = useState(false);
  
  const [activeSessionCourseId, setActiveSessionCourseId] = useState('');
  const [sessionRoom, setSessionRoom] = useState('Lecture Hall A');
  const [sessionDuration, setSessionDuration] = useState(15); // in minutes
  const [isCreatingSession, setIsCreatingSession] = useState(false);
  const [lecturerActiveSession, setLecturerActiveSession] = useState<AttendanceSession | null>(null);
  const [lecturerActiveCheckins, setLecturerActiveCheckins] = useState<CheckIn[]>([]);
  
  // Student State
  const [studentName, setStudentName] = useState(() => localStorage.getItem('ar_student_name') || '');
  const [studentEmail, setStudentEmail] = useState(() => localStorage.getItem('ar_student_email') || '');
  const [studentDevice, setStudentDevice] = useState(() => {
    const ua = navigator.userAgent;
    if (ua.includes('iPhone')) return 'iPhone';
    if (ua.includes('iPad')) return 'iPad';
    if (ua.includes('Android')) return 'Android Phone';
    return 'MacBook Pro';
  });
  const [isProfileSaved, setIsProfileSaved] = useState(() => !!localStorage.getItem('ar_student_name'));
  const [isScanning, setIsScanning] = useState(false);
  const [foundBeacons, setFoundBeacons] = useState<(AttendanceSession & { distance: number; rssi: number })[]>([]);
  const [selectedBeaconToCheckin, setSelectedBeaconToCheckin] = useState<AttendanceSession | null>(null);
  const [pinInputs, setPinInputs] = useState<string[]>(['', '', '', '']);
  const [checkingIn, setCheckingIn] = useState(false);
  const [checkInSuccess, setCheckInSuccess] = useState<string | null>(null); // Course name upon success
  const [checkInMode, setCheckInMode] = useState<'bluetooth' | 'qr'>('bluetooth');
  const [studentHistory, setStudentHistory] = useState<CheckIn[]>([]);
  
  // Report Filter State
  const [reportCourseId, setReportCourseId] = useState<string>('');
  const [reportMonth, setReportMonth] = useState<string>('2026-06');
  const [allPastSessions, setAllPastSessions] = useState<AttendanceSession[]>([]);
  const [allPastCheckins, setAllPastCheckins] = useState<CheckIn[]>([]);

  // Lecturer-only student lookup state
  const [lookupCourseId, setLookupCourseId] = useState<string>('');
  const [lookupQuery, setLookupQuery] = useState('');
  const [lookupSessions, setLookupSessions] = useState<AttendanceSession[]>([]);
  const [lookupCheckins, setLookupCheckins] = useState<CheckIn[]>([]);
  const [lookupLoading, setLookupLoading] = useState(false);

  // Notification / Alert message
  const [alertMsg, setAlertMsg] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);

  // Firebase Auth states
  const [authUser, setAuthUser] = useState<FirebaseUser | null>(null);
  const [userProfile, setUserProfile] = useState<AppUser | null>(null);
  const [authMode, setAuthMode] = useState<'signin' | 'signup' | 'forgot'>('signin');
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authName, setAuthName] = useState('');
  const [authRole, setAuthRole] = useState<'lecturer' | 'student'>('student');
  const [authLoading, setAuthLoading] = useState(false);
  const [isAuthChecking, setIsAuthChecking] = useState(true);

  // Keep latest authRole in a ref so the auth listener is subscribed only once
  const authRoleRef = useRef(authRole);
  useEffect(() => { authRoleRef.current = authRole; }, [authRole]);

  // Sync auth state (never blocks the UI on the network)
  useEffect(() => {
    const applyProfile = (profile: AppUser) => {
      setUserProfile(profile);
      setRole(profile.role);
      localStorage.setItem('ar_role', profile.role);
      if (profile.role === 'student') {
        setStudentName(profile.name);
        setStudentEmail(profile.email);
        localStorage.setItem('ar_student_name', profile.name);
        localStorage.setItem('ar_student_email', profile.email);
        setIsProfileSaved(true);
      }
    };

    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setAuthUser(user);
      if (!user) {
        setUserProfile(null);
        setIsAuthChecking(false);
        return;
      }

      const userDocRef = doc(db, 'users', user.uid);
      let resolved = false;

      // 1) Instant: profile from the on-device cache (works offline)
      getDocFromCache(userDocRef)
        .then((snap) => {
          if (snap.exists()) {
            resolved = true;
            applyProfile(snap.data() as AppUser);
          }
        })
        .catch(() => { /* not cached yet */ })
        .finally(() => {
          // Let the user in right away; don't wait for the network
          setIsAuthChecking(false);
        });

      // 2) Background: refresh from server when a connection is available
      getDoc(userDocRef)
        .then((snap) => {
          if (snap.exists()) {
            resolved = true;
            applyProfile(snap.data() as AppUser);
          } else if (!resolved) {
            const r = authRoleRef.current;
            setUserProfile({
              uid: user.uid,
              email: user.email || '',
              name: user.displayName || user.email?.split('@')[0] || 'User',
              role: r,
              createdAt: new Date()
            });
            setRole(r);
            localStorage.setItem('ar_role', r);
          }
        })
        .catch((err) => console.warn('Profile refresh skipped (offline/slow):', err?.code || err))
        .finally(() => setIsAuthChecking(false));
    });
    return () => unsubscribe();
  }, []);

  const handleSignIn = async (e: FormEvent) => {
    e.preventDefault();
    if (!authEmail.trim() || !authPassword) {
      setAlertMsg({ type: 'error', text: 'Email and password are required' });
      return;
    }
    setAuthLoading(true);
    try {
      await signInWithEmailAndPassword(auth, authEmail.trim(), authPassword);
      setAlertMsg({ type: 'success', text: 'Logged in successfully!' });
      setAuthEmail('');
      setAuthPassword('');
    } catch (err: any) {
      console.error(err);
      let errorText = 'Login failed. Please check your credentials.';
      if (err.code === 'auth/user-not-found' || err.code === 'auth/wrong-password' || err.code === 'auth/invalid-credential') {
        errorText = 'Incorrect email or password.';
      }
      setAlertMsg({ type: 'error', text: errorText });
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignUp = async (e: FormEvent) => {
    e.preventDefault();
    if (!authEmail.trim() || !authPassword || !authName.trim()) {
      setAlertMsg({ type: 'error', text: 'Please fill in all registration fields' });
      return;
    }
    if (authPassword.length < 6) {
      setAlertMsg({ type: 'error', text: 'Password must be at least 6 characters long.' });
      return;
    }
    setAuthLoading(true);
    try {
      const userCredential = await createUserWithEmailAndPassword(auth, authEmail.trim(), authPassword);
      const user = userCredential.user;

      const profile: AppUser = {
        uid: user.uid,
        email: authEmail.trim().toLowerCase(),
        name: authName.trim(),
        role: authRole,
        createdAt: serverTimestamp()
      };

      await setDoc(doc(db, 'users', user.uid), profile);
      setUserProfile(profile);
      setRole(authRole);
      localStorage.setItem('ar_role', authRole);

      if (authRole === 'student') {
        setStudentName(authName.trim());
        setStudentEmail(authEmail.trim().toLowerCase());
        localStorage.setItem('ar_student_name', authName.trim());
        localStorage.setItem('ar_student_email', authEmail.trim().toLowerCase());
        setIsProfileSaved(true);
      }

      setAlertMsg({ type: 'success', text: 'Registration completed successfully!' });
      setAuthEmail('');
      setAuthPassword('');
      setAuthName('');
    } catch (err: any) {
      console.error(err);
      let errorText = 'Registration failed: ' + (err.code || err.message || 'Unknown error');
      if (err.code === 'auth/email-already-in-use') {
        errorText = 'This email is already registered.';
      } else if (err.code === 'auth/network-request-failed') {
        errorText = 'No internet connection. Please check your network and try again.';
      } else if (err.code === 'auth/invalid-email') {
        errorText = 'Invalid email address format.';
      }
      setAlertMsg({ type: 'error', text: errorText });
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignOut = async () => {
    try {
      await signOut(auth);
      setAlertMsg({ type: 'success', text: 'Logged out successfully.' });
    } catch (err) {
      console.error(err);
      setAlertMsg({ type: 'error', text: 'Failed to sign out.' });
    }
  };

  const handleForgotPassword = async () => {
    if (!authEmail.trim()) {
      setAlertMsg({ type: 'error', text: 'Please enter your email address in the input field first.' });
      return;
    }
    setAuthLoading(true);
    try {
      await sendPasswordResetEmail(auth, authEmail.trim());
      setAlertMsg({ type: 'success', text: `Password reset link has been successfully sent to ${authEmail}! Please check your Gmail inbox.` });
    } catch (err: any) {
      console.error(err);
      let errorText = 'Failed to send password reset email. Please make sure the email is registered.';
      if (err.code === 'auth/invalid-email') {
        errorText = 'The email address is invalid.';
      } else if (err.code === 'auth/user-not-found') {
        errorText = 'No user found with this email address.';
      }
      setAlertMsg({ type: 'error', text: errorText });
    } finally {
      setAuthLoading(false);
    }
  };

  // Courses: live + cache-first. First paint comes from the on-device cache,
  // so there is no "synchronizing" wait. Hard 1.2s cap on the spinner regardless.
  useEffect(() => {
    const cap = setTimeout(() => setLoading(false), 1200);
    let firstSet = false;
    const unsubscribe = onSnapshot(
      coursesCol,
      (snapshot) => {
        const list = snapshot.docs.map(d => ({ id: d.id, ...d.data() } as Course));
        setCourses(list);
        if (list.length > 0) {
          setActiveSessionCourseId(prev => prev || list[0].id);
          setReportCourseId(prev => prev || list[0].id);
          setLookupCourseId(prev => prev || list[0].id);
        }
        setLoading(false);
        // Seed demo data once per device, only if the SERVER confirms it is empty
        if (!firstSet && !snapshot.metadata.fromCache && snapshot.empty) {
          seedDatabaseIfEmpty();
        }
        firstSet = true;
      },
      (err) => {
        console.warn('Courses listener error:', err?.code || err);
        setLoading(false);
      }
    );
    return () => { clearTimeout(cap); unsubscribe(); };
  }, []);

  // Keep the latest lecturer session in a ref so listeners subscribe ONCE per session id
  const lecturerSessionRef = useRef<AttendanceSession | null>(null);
  useEffect(() => { lecturerSessionRef.current = lecturerActiveSession; }, [lecturerActiveSession]);

  // Sync active sessions in real time (subscribe once)
  useEffect(() => {
    const q = query(sessionsCol, where('status', '==', 'active'));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const activeList = snapshot.docs.map(d => ({ id: d.id, ...d.data() } as AttendanceSession));
      setActiveSessions(activeList);

      const mine = lecturerSessionRef.current;
      if (mine) {
        const stillActive = activeList.find(s => s.id === mine.id);
        // Don't drop a just-created session because of a stale cache snapshot
        if (stillActive) {
          setLecturerActiveSession(stillActive);
        } else if (!snapshot.metadata.fromCache && !snapshot.metadata.hasPendingWrites) {
          setLecturerActiveSession(null);
        }
      }
    }, (err) => console.warn('Sessions listener error:', err?.code || err));
    return () => unsubscribe();
  }, []);

  // Sync checkins for the lecturer's active session in real-time
  const lecturerSessionId = lecturerActiveSession?.id;
  useEffect(() => {
    if (!lecturerSessionId) {
      setLecturerActiveCheckins([]);
      return;
    }

    const q = query(
      checkinsCol, 
      where('sessionId', '==', lecturerSessionId),
      orderBy('timestamp', 'desc')
    );

    const unsubscribe = onSnapshot(q, (snapshot) => {
      const checkinList = snapshot.docs.map(d => ({ id: d.id, ...d.data() } as CheckIn));
      setLecturerActiveCheckins(checkinList);

      const cur = lecturerSessionRef.current;
      if (cur && !snapshot.metadata.fromCache && checkinList.length !== cur.studentCount) {
        updateDoc(doc(db, 'sessions', lecturerSessionId), {
          studentCount: checkinList.length
        }).catch(() => {});
      }
    }, (error) => {
      console.error("Error subscribing to checkins:", error);
    });

    return () => unsubscribe();
  }, [lecturerSessionId]);

  // Load reports data (all historical sessions and checkins)
  useEffect(() => {
    if (lecturerTab === 'reports' || lecturerTab === 'dashboard') {
      // Bounded reads: only the most recent records, so 3G never downloads the whole DB
      const unsubSess = onSnapshot(query(sessionsCol, orderBy('createdAt', 'desc'), limit(200)), (snapshot) => {
        const list = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as AttendanceSession));
        setAllPastSessions(list);
      });

      const unsubCheck = onSnapshot(query(checkinsCol, orderBy('timestamp', 'desc'), limit(1500)), (snapshot) => {
        const list = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as CheckIn));
        setAllPastCheckins(list);
      });

      return () => {
        unsubSess();
        unsubCheck();
      };
    }
  }, [lecturerTab]);

  // A user only counts as a lecturer when their signed-in profile says so
  // (the role toggle in localStorage alone is never enough).
  const isLecturer = role === 'lecturer' && userProfile?.role === 'lecturer';

  // Rotate the QR token while the lecturer's session is live, so screenshots go stale.
  useEffect(() => {
    if (!lecturerSessionId) return;
    const id = lecturerSessionId;
    const timer = setInterval(() => {
      const cur = lecturerSessionRef.current;
      if (!cur || cur.id !== id) return;
      updateDoc(doc(db, 'sessions', id), {
        prevQrToken: cur.qrToken || '',
        qrToken: generateQrToken(),
      }).catch(() => {});
    }, QR_ROTATE_MS);
    return () => clearInterval(timer);
  }, [lecturerSessionId]);

  // Lecturer-only: load every session + check-in of the selected course for the student lookup
  useEffect(() => {
    if (!isLecturer || lecturerTab !== 'lookup' || !lookupCourseId) return;
    setLookupLoading(true);
    setLookupSessions([]);
    setLookupCheckins([]);
    const unsubSess = onSnapshot(
      query(sessionsCol, where('courseId', '==', lookupCourseId)),
      (snap) => {
        setLookupSessions(snap.docs.map(d => ({ id: d.id, ...d.data() } as AttendanceSession)));
        setLookupLoading(false);
      },
      (err) => { console.warn('Lookup sessions error:', err?.code || err); setLookupLoading(false); }
    );
    const unsubCheck = onSnapshot(
      query(checkinsCol, where('courseId', '==', lookupCourseId)),
      (snap) => setLookupCheckins(snap.docs.map(d => ({ id: d.id, ...d.data() } as CheckIn))),
      (err) => console.warn('Lookup check-ins error:', err?.code || err)
    );
    return () => { unsubSess(); unsubCheck(); };
  }, [isLecturer, lecturerTab, lookupCourseId]);

  // Load student personal history based on email
  useEffect(() => {
    if (role === 'student' && studentEmail) {
      const q = query(checkinsCol, where('studentEmail', '==', studentEmail), limit(300));
      const unsubscribe = onSnapshot(q, (snapshot) => {
        const list = snapshot.docs.map(doc => {
          const data = doc.data();
          return { id: doc.id, ...data } as CheckIn;
        });
        // Sort client side to keep simple indexes
        list.sort((a, b) => {
          const tA = a.timestamp?.seconds || 0;
          const tB = b.timestamp?.seconds || 0;
          return tB - tA; // descending
        });
        setStudentHistory(list);
      });
      return () => unsubscribe();
    }
  }, [role, studentEmail]);

  // Alert dismisser
  useEffect(() => {
    if (alertMsg) {
      const timer = setTimeout(() => setAlertMsg(null), 5000);
      return () => clearTimeout(timer);
    }
  }, [alertMsg]);

  // Save role preference
  const handleRoleToggle = (newRole: 'lecturer' | 'student') => {
    setRole(newRole);
    localStorage.setItem('ar_role', newRole);
    setCheckInSuccess(null);
    setSelectedBeaconToCheckin(null);
    setPinInputs(['', '', '', '']);
  };

  // Create a new class
  const handleCreateCourse = async (e: FormEvent) => {
    e.preventDefault();
    if (!newCourseCode || !newCourseName) {
      setAlertMsg({ type: 'error', text: 'Please fill in code and name' });
      return;
    }

    try {
      // Queue the write locally; it uploads whenever a connection exists.
      const docRef = doc(coursesCol);
      setDoc(docRef, {
        code: newCourseCode.toUpperCase().trim(),
        name: newCourseName.trim(),
        schedule: newCourseSchedule.trim() || 'TBD',
        studentCount: newCourseStudents || 20,
        lecturer: 'Dr. Mark Wainaina',
        createdAt: serverTimestamp()
      }).catch((e) => console.error('Course upload failed', e));
      // (the live courses listener adds it to the list instantly from the local cache)
      setActiveSessionCourseId(docRef.id);
      
      setNewCourseCode('');
      setNewCourseName('');
      setNewCourseSchedule('');
      setIsAddingCourse(false);
      setAlertMsg({ type: 'success', text: `Class ${newCourseCode} added successfully!` });
    } catch (err) {
      console.error(err);
      setAlertMsg({ type: 'error', text: 'Failed to create class.' });
    }
  };

  // Start active Attendance Session (broadcasts a real BLE beacon on native Android)
  const handleStartBeacon = async () => {
    if (!activeSessionCourseId) {
      setAlertMsg({ type: 'error', text: 'Please select a class first.' });
      return;
    }

    const selectedCourse = courses.find(c => c.id === activeSessionCourseId);
    if (!selectedCourse) return;

    setIsCreatingSession(true);
    try {
      const sessionId = `sess_${Date.now()}`;
      const expiresAtDate = new Date();
      expiresAtDate.setMinutes(expiresAtDate.getMinutes() + Number(sessionDuration));

      // Generate random pin
      const pin = Math.floor(1000 + Math.random() * 9000).toString();

      // Unique BLE service UUID for this session's beacon
      const beaconId = generateBeaconUuid();

      let bleWarning: string | null = null;
      if (isNativeAndroid()) {
        try {
          await startBroadcasting(beaconId, selectedCourse.code);
        } catch (bleErr: any) {
          console.error('Real BLE broadcast failed', bleErr);
          bleWarning = bleErr?.message || 'Unknown Bluetooth error.';
        }
      }

      const sessionData: AttendanceSession = {
        id: sessionId,
        courseId: selectedCourse.id,
        courseCode: selectedCourse.code,
        courseName: selectedCourse.name,
        status: 'active',
        beaconId,
        pin,
        room: sessionRoom || 'Lecture Hall A',
        createdAt: Timestamp.now(),
        expiresAt: Timestamp.fromDate(expiresAtDate),
        studentCount: 0,
        qrToken: generateQrToken(),
        prevQrToken: ''
      };

      setDoc(doc(db, 'sessions', sessionId), sessionData).catch((e) => console.error('Session upload failed', e));
      setLecturerActiveSession(sessionData);
      setLecturerTab('sessions');

      if (bleWarning) {
        setAlertMsg({ type: 'error', text: `Session created, but real Bluetooth broadcast failed: ${bleWarning}` });
      } else if (isNativeAndroid()) {
        setAlertMsg({ type: 'success', text: `Live Bluetooth beacon broadcasting for ${selectedCourse.code}!` });
      } else {
        setAlertMsg({ type: 'success', text: `Attendance Beacon started for ${selectedCourse.code}! (Real Bluetooth requires the Android app.)` });
      }
    } catch (err) {
      console.error(err);
      setAlertMsg({ type: 'error', text: 'Failed to start attendance session.' });
    } finally {
      setIsCreatingSession(false);
    }
  };

  // Stop active session (also stops the real BLE broadcast, if any)
  const handleStopBeacon = async (sessionId: string) => {
    try {
      await stopBroadcasting();
      const docRef = doc(db, 'sessions', sessionId);
      updateDoc(docRef, { status: 'completed' }).catch((e) => console.error('Stop upload failed', e));
      setLecturerActiveSession(null);
      setLecturerActiveCheckins([]);
      setAlertMsg({ type: 'success', text: 'Attendance beacon session closed.' });
    } catch (err) {
      console.error(err);
      setAlertMsg({ type: 'error', text: 'Failed to stop session.' });
    }
  };

  // Save student profile
  const handleSaveProfile = (e: FormEvent) => {
    e.preventDefault();
    if (!studentName.trim() || !studentEmail.trim()) {
      setAlertMsg({ type: 'error', text: 'Name and Email are required!' });
      return;
    }
    localStorage.setItem('ar_student_name', studentName.trim());
    localStorage.setItem('ar_student_email', studentEmail.trim());
    localStorage.setItem('ar_student_device', studentDevice);
    setIsProfileSaved(true);
    setAlertMsg({ type: 'success', text: 'Profile saved successfully!' });
  };

  // Scan for nearby beacons — real BLE scan on native Android, simulated on web/PWA
  const handleStartScan = async () => {
    if (!isProfileSaved) {
      setAlertMsg({ type: 'error', text: 'Please configure your student details first.' });
      return;
    }
    setIsScanning(true);
    setFoundBeacons([]);
    setSelectedBeaconToCheckin(null);

    if (isNativeAndroid()) {
      try {
        const detected = new Map<string, number>(); // beaconUuid -> latest rssi

        await scanForBeacons(6000, (beacon) => {
          detected.set(beacon.uuid, beacon.rssi);
        });

        const scanned = activeSessions
          .filter(sess => detected.has(sess.beaconId))
          .map(sess => {
            const rssi = detected.get(sess.beaconId)!;
            return { ...sess, rssi, distance: rssiToDistance(rssi) };
          });

        setFoundBeacons(scanned);
        setIsScanning(false);

        if (scanned.length === 0) {
          setAlertMsg({ type: 'info', text: 'No real Bluetooth signals found. Make sure a lecturer has started a beacon and Bluetooth is turned on.' });
        } else {
          setAlertMsg({ type: 'success', text: `Detected ${scanned.length} real Bluetooth classroom beacon(s) nearby!` });
        }
      } catch (err: any) {
        console.error('Real BLE scan failed', err);
        setIsScanning(false);
        setAlertMsg({ type: 'error', text: `Bluetooth scan failed: ${err?.message || err}. Check that Bluetooth and Location are enabled.` });
      }
      return;
    }

    // Web/PWA fallback: browsers cannot passively scan for BLE peripherals,
    // so simulate signal discovery for demo/preview purposes.
    setTimeout(() => {
      if (activeSessions.length === 0) {
        setAlertMsg({ type: 'info', text: 'No active Bluetooth signals found in the classroom.' });
        setIsScanning(false);
        return;
      }

      // Populate beacons with simulated RSSI signal and distance
      const scanned = activeSessions.map(sess => {
        // Higher signal is closer, e.g., -50dBm is right next to it, -80dBm is further
        const rssi = -Math.floor(52 + Math.random() * 22);
        // Formula: distance ~ 10 ^ ((Measured Power - RSSI) / (10 * N))
        const distance = parseFloat((0.2 + (80 + rssi) / 10).toFixed(1)); 
        return {
          ...sess,
          rssi,
          distance
        };
      });

      setFoundBeacons(scanned);
      setIsScanning(false);
      setAlertMsg({ type: 'success', text: `Discovered ${scanned.length} active Bluetooth classroom beacons! (Simulated — open the Android app for real BLE.)` });
    }, 2200);
  };

  // PIN Input management
  const handlePinChange = (index: number, val: string) => {
    if (isNaN(Number(val))) return;
    const nextPin = [...pinInputs];
    nextPin[index] = val.slice(-1);
    setPinInputs(nextPin);

    // Auto-focus next input
    if (val && index < 3) {
      const nextInput = document.getElementById(`pin-${index + 1}`);
      nextInput?.focus();
    }
  };

  // Submit check-in
  const handleCheckInSubmit = async () => {
    if (!selectedBeaconToCheckin) return;
    const enteredPin = pinInputs.join('');
    
    if (enteredPin.length !== 4) {
      setAlertMsg({ type: 'error', text: 'Please enter the 4-digit PIN displayed on the screen.' });
      return;
    }

    if (enteredPin !== selectedBeaconToCheckin.pin) {
      setAlertMsg({ type: 'error', text: 'Incorrect attendance security PIN.' });
      return;
    }

    // Find dynamic rssi/distance of selected beacon
    const matchBeacon = foundBeacons.find(b => b.id === selectedBeaconToCheckin.id);
    setCheckingIn(true);
    try {
      recordCheckIn(selectedBeaconToCheckin, matchBeacon?.distance || 1.2, matchBeacon?.rssi || -61, 'ble');
      setPinInputs(['', '', '', '']);
      setSelectedBeaconToCheckin(null);
    } catch (err) {
      console.error(err);
      setAlertMsg({ type: 'error', text: 'Check-in failed. Please try again.' });
    } finally {
      setCheckingIn(false);
    }
  };

  // Writes the student's check-in (shared by the Bluetooth and QR paths)
  const recordCheckIn = (
    session: AttendanceSession,
    distance: number,
    rssi: number,
    method: 'ble' | 'qr'
  ) => {
    const checkInId = `checkin_${session.id}_${studentEmail.replace(/[^a-zA-Z0-9]/g, '_')}`;
    const checkinData: CheckIn = {
      id: checkInId,
      sessionId: session.id,
      courseId: session.courseId,
      studentId: studentEmail.split('@')[0],
      studentName: studentName.trim(),
      studentEmail: studentEmail.trim(),
      timestamp: Timestamp.now(),
      distance,
      rssi,
      deviceInfo: studentDevice,
      method
    };

    // Saved on-device instantly; uploads automatically on any connection (3G/4G/5G/WiFi).
    setDoc(doc(db, 'checkins', checkInId), checkinData).catch((e) => console.error('Check-in upload failed', e));

    setCheckInSuccess(session.courseCode);
    setAlertMsg({ type: 'success', text: navigator.onLine ? 'Attendance checked in successfully!' : 'Checked in! Saved on your phone — it will upload automatically when you get signal.' });
  };

  // A QR code was scanned by the student's camera
  const handleQrScanned = (text: string) => {
    const parsed = parseQrPayload(text);
    if (!parsed) {
      setAlertMsg({ type: 'error', text: "That QR code isn't an attendance code. Scan the one on your lecturer's screen." });
      return;
    }
    const session = activeSessions.find(s => s.id === parsed.sessionId);
    if (!session) {
      setAlertMsg({ type: 'error', text: 'This class session is no longer active.' });
      return;
    }
    const exp = session.expiresAt?.toDate ? session.expiresAt.toDate() : null;
    if (exp && exp.getTime() < Date.now()) {
      setAlertMsg({ type: 'error', text: 'This session has expired.' });
      return;
    }
    if (parsed.token !== session.qrToken && parsed.token !== session.prevQrToken) {
      setAlertMsg({ type: 'error', text: 'This QR code has expired. Scan the current one on the lecturer\'s screen.' });
      return;
    }
    recordCheckIn(session, 0, 0, 'qr');
  };

  // Trigger simulated students (For demonstration & presentation)
  const handleSimulateCheckins = async () => {
    if (!lecturerActiveSession) {
      setAlertMsg({ type: 'error', text: 'Start an active beacon session first!' });
      return;
    }

    const mockStudents = [
      { name: 'Michael Wainaina', email: 'm.wainaina@university.edu', device: 'Nokia 8.3 5G' },
      { name: 'Evelyn Njoki', email: 'evelyn.nj@university.edu', device: 'iPhone 14' },
      { name: 'Timothy Kiprop', email: 'tim.kip@university.edu', device: 'Samsung Galaxy A54' },
      { name: 'Abdi Hassan', email: 'abdi.h@university.edu', device: 'Tecno Camon 20' },
      { name: 'Faith Wambua', email: 'faith.w@university.edu', device: 'iPhone 11' },
      { name: 'Brian Ochieng', email: 'brian.o@university.edu', device: 'Xiaomi Redmi Note 12' },
    ];

    setAlertMsg({ type: 'info', text: 'Broadcasting signal verification...' });
    
    // Check which ones are not checked in yet
    const currentEmails = lecturerActiveCheckins.map(c => c.studentEmail);
    const filterMock = mockStudents.filter(s => !currentEmails.includes(s.email));

    if (filterMock.length === 0) {
      setAlertMsg({ type: 'info', text: 'All demo students have already checked in.' });
      return;
    }

    // Add up to 3 random mock check-ins
    const batchCount = Math.min(3, filterMock.length);
    const toCheckIn = filterMock.sort(() => 0.5 - Math.random()).slice(0, batchCount);

    try {
      for (const student of toCheckIn) {
        const studentId = student.email.split('@')[0];
        const checkInId = `checkin_${lecturerActiveSession.id}_${studentId}`;
        const distance = parseFloat((0.8 + Math.random() * 3).toFixed(2));
        const rssi = -Math.floor(58 + Math.random() * 20);

        setDoc(doc(db, 'checkins', checkInId), {
          id: checkInId,
          sessionId: lecturerActiveSession.id,
          courseId: lecturerActiveSession.courseId,
          studentId,
          studentName: student.name,
          studentEmail: student.email,
          timestamp: Timestamp.now(),
          distance,
          rssi,
          deviceInfo: student.device
        });
      }
      setAlertMsg({ type: 'success', text: `Simulated check-in for ${batchCount} students near the lectern!` });
    } catch (err) {
      console.error(err);
      setAlertMsg({ type: 'error', text: 'Failed to simulate check-ins.' });
    }
  };

  // Generate automated monthly reports metrics
  const reportMetrics = useMemo(() => {
    if (!reportCourseId) return null;

    const course = courses.find(c => c.id === reportCourseId);
    if (!course) return null;

    // Filter sessions matching course and selected month
    const courseSessions = allPastSessions.filter(s => {
      if (s.courseId !== reportCourseId) return false;
      const t = s.createdAt;
      if (!t) return false;
      const date = t.toDate ? t.toDate() : new Date(t);
      const year = date.getUTCFullYear();
      const month = String(date.getUTCMonth() + 1).padStart(2, '0');
      return `${year}-${month}` === reportMonth;
    });

    // Enrolled/Checked in students across these sessions
    const sessionIds = courseSessions.map(s => s.id);
    const courseCheckins = allPastCheckins.filter(c => sessionIds.includes(c.sessionId));

    // Calculate unique student attendance counts
    const studentAttendanceMap: Record<string, { name: string, email: string, attended: number, devices: Set<string> }> = {};
    
    // Seed student directory with some known standard students + anyone checked in
    const knownStudents = [
      { name: 'John Doe', email: 'john.doe@university.edu' },
      { name: 'Jane Smith', email: 'jane.smith@university.edu' },
      { name: 'Alex Mwangi', email: 'alex.mwangi@university.edu' },
      { name: 'Sarah Connor', email: 'sarah.c@university.edu' },
      { name: 'Kevin Mitnick', email: 'kevin.m@university.edu' },
      { name: 'David Beckham', email: 'david.b@university.edu' },
      { name: 'Grace Hopper', email: 'grace.h@university.edu' },
      { name: 'Alan Turing', email: 'alan.t@university.edu' },
      { name: 'Ada Lovelace', email: 'ada.l@university.edu' },
      { name: 'Michael Jordan', email: 'mj.23@university.edu' },
      { name: 'Michael Wainaina', email: 'm.wainaina@university.edu' },
      { name: 'Evelyn Njoki', email: 'evelyn.nj@university.edu' },
      { name: 'Timothy Kiprop', email: 'tim.kip@university.edu' },
      { name: 'Abdi Hassan', email: 'abdi.h@university.edu' },
      { name: 'Faith Wambua', email: 'faith.w@university.edu' },
      { name: 'Brian Ochieng', email: 'brian.o@university.edu' }
    ].slice(0, course.studentCount);

    // Initialize map
    for (const s of knownStudents) {
      studentAttendanceMap[s.email] = {
        name: s.name,
        email: s.email,
        attended: 0,
        devices: new Set()
      };
    }

    // Populate active records
    for (const check of courseCheckins) {
      if (!studentAttendanceMap[check.studentEmail]) {
        studentAttendanceMap[check.studentEmail] = {
          name: check.studentName,
          email: check.studentEmail,
          attended: 0,
          devices: new Set()
        };
      }
      studentAttendanceMap[check.studentEmail].attended += 1;
      if (check.deviceInfo) {
        studentAttendanceMap[check.studentEmail].devices.add(check.deviceInfo);
      }
    }

    const studentList = Object.values(studentAttendanceMap).map(std => {
      const rate = courseSessions.length > 0 ? (std.attended / courseSessions.length) * 100 : 0;
      return {
        ...std,
        rate: parseFloat(rate.toFixed(1)),
        device: Array.from(std.devices)[0] || 'Unknown Device'
      };
    });

    // Sort students by attendance rate descending
    studentList.sort((a, b) => b.rate - a.rate);

    // Calculate aggregated metrics
    const totalSessions = courseSessions.length;
    const avgAttendanceNum = totalSessions > 0 
      ? courseSessions.reduce((acc, curr) => acc + curr.studentCount, 0) / totalSessions 
      : 0;
    
    // Average attendance rate relative to the official course capacity
    const avgAttendanceRate = course.studentCount > 0 
      ? parseFloat(((avgAttendanceNum / course.studentCount) * 100).toFixed(1)) 
      : 0;

    const excellentAttendees = studentList.filter(s => s.rate >= 90);
    const lowAttendees = studentList.filter(s => s.rate < 75);

    // Chart Data representation (weekly or class by class dates)
    const chartData = courseSessions.map(sess => {
      const dateObj = sess.createdAt?.toDate ? sess.createdAt.toDate() : new Date(sess.createdAt);
      const displayDate = dateObj.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
      const rate = course.studentCount > 0 ? (sess.studentCount / course.studentCount) * 100 : 0;
      return {
        label: displayDate,
        checkedIn: sess.studentCount,
        percentage: parseFloat(rate.toFixed(1))
      };
    }).sort((a,b) => new Date(a.label).getTime() - new Date(b.label).getTime());

    return {
      courseName: course.name,
      courseCode: course.code,
      totalSessions,
      avgAttendanceNum: parseFloat(avgAttendanceNum.toFixed(1)),
      avgAttendanceRate,
      studentList,
      excellentAttendeesCount: excellentAttendees.length,
      lowAttendeesCount: lowAttendees.length,
      chartData
    };
  }, [reportCourseId, reportMonth, allPastSessions, allPastCheckins, courses]);

  // Lecturer-only: attendance percentage of the students matching the typed name
  const lookupResults = useMemo(() => {
    const course = courses.find(c => c.id === lookupCourseId);
    const now = Date.now();
    const toMs = (t: any) => (t?.toDate ? t.toDate().getTime() : t ? new Date(t).getTime() : 0);

    // Sessions that count toward the percentage: finished ones (or past their end time).
    // A class that is still running is left out so nobody is marked absent mid-lecture.
    const held = lookupSessions
      .filter(s => s.status === 'completed' || (toMs(s.expiresAt) > 0 && toMs(s.expiresAt) < now))
      .sort((a, b) => toMs(a.createdAt) - toMs(b.createdAt));
    const heldIds = new Set(held.map(s => s.id));

    // Group check-ins by student (email is the stable identity)
    const byStudent = new Map<string, { name: string; email: string; sessionIds: Set<string>; lastSeen: number }>();
    for (const c of lookupCheckins) {
      if (!heldIds.has(c.sessionId)) continue;
      const key = (c.studentEmail || c.studentId || c.studentName).toLowerCase();
      const entry = byStudent.get(key) || { name: c.studentName, email: c.studentEmail, sessionIds: new Set<string>(), lastSeen: 0 };
      entry.sessionIds.add(c.sessionId);
      const ts = toMs(c.timestamp);
      if (ts >= entry.lastSeen) { entry.lastSeen = ts; entry.name = c.studentName; }
      byStudent.set(key, entry);
    }

    const tokens = lookupQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const matches = tokens.length === 0 ? [] : Array.from(byStudent.values())
      .filter(st => {
        const hay = `${st.name} ${st.email}`.toLowerCase();
        return tokens.every(t => hay.includes(t));
      })
      .map(st => {
        const attended = st.sessionIds.size;
        const percent = held.length > 0 ? (attended / held.length) * 100 : 0;
        return {
          ...st,
          attended,
          percent: parseFloat(percent.toFixed(1)),
          sessions: held.map(s => ({
            id: s.id,
            date: new Date(toMs(s.createdAt)),
            present: st.sessionIds.has(s.id),
          })),
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));

    return {
      courseCode: course?.code || '',
      courseName: course?.name || '',
      totalHeld: held.length,
      liveInProgress: lookupSessions.length - held.length,
      matches,
    };
  }, [courses, lookupCourseId, lookupSessions, lookupCheckins, lookupQuery]);

  // Lecturer Dashboard General Metrics
  const lecturerGeneralStats = useMemo(() => {
    const activeBeaconCount = activeSessions.length;
    const activeBeacon = activeSessions[0] || null;

    // Filter reports for overall statistics
    const totalHeldSessions = allPastSessions.filter(s => s.status === 'completed').length;
    const totalCheckinsCount = allPastCheckins.length;

    return {
      activeBeaconCount,
      activeBeacon,
      totalHeldSessions,
      totalCheckinsCount
    };
  }, [activeSessions, allPastSessions, allPastCheckins]);

  // Handle report printing
  const handlePrintReport = () => {
    window.print();
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col font-sans selection:bg-emerald-500 selection:text-slate-950 antialiased">
      
      {/* Visual background cosmic glow */}
      <div className="fixed inset-0 overflow-hidden pointer-events-none z-0">
        <div className="absolute top-[-10%] left-[-10%] w-[50%] h-[50%] rounded-full bg-emerald-500/5 blur-[120px]" />
        <div className="absolute bottom-[-10%] right-[-10%] w-[60%] h-[60%] rounded-full bg-teal-500/5 blur-[150px]" />
        <div className="absolute top-[40%] right-[20%] w-[350px] h-[350px] rounded-full bg-emerald-500/[0.02] blur-[80px]" />
      </div>

      {/* TOP HEADER */}
      <header className="sticky top-0 z-40 bg-slate-950/85 backdrop-blur-md border-b border-slate-900 shadow-xl px-4 py-3 sm:px-6">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4">
          
          {/* Logo Brand with Strathmore University Crest and Attendance Radar */}
          <div className="flex items-center gap-3">
            {/* Strathmore Crest Shield component */}
            <div className="relative w-11 h-11 flex items-center justify-center bg-gradient-to-b from-[#800020] to-[#4A0010] rounded-xl border border-amber-500/40 p-0.5 shadow-md shadow-red-950/20">
              <div className="w-full h-full relative flex items-center justify-center overflow-hidden rounded-lg">
                <div className="absolute inset-0 flex">
                  <div className="w-1/2 bg-[#800020]" />
                  <div className="w-1/2 bg-blue-900" />
                </div>
                <div className="absolute bottom-0 inset-x-0 h-1/3 bg-amber-400" />
                <div className="z-10 bg-slate-950/90 p-1 rounded-md border border-amber-400/40">
                  <Award className="w-4 h-4 text-amber-400 animate-pulse" />
                </div>
              </div>
            </div>

            <div className="h-8 w-px bg-slate-800" />

            <div className="flex items-center gap-2">
              <div className="relative flex items-center justify-center w-8 h-8 rounded-lg bg-emerald-500/10 p-0.5 border border-emerald-500/20">
                <RadarIcon className="w-4 h-4 text-emerald-400 animate-pulse" />
              </div>
              <div>
                <h1 className="text-md font-extrabold tracking-tight bg-gradient-to-r from-white via-slate-100 to-slate-300 bg-clip-text text-transparent">
                  Strathmore Attendance Radar
                </h1>
                <p className="text-[9px] text-emerald-400 font-mono tracking-widest uppercase">Bluetooth BLE Check-In</p>
              </div>
            </div>
          </div>

          {/* User Profile / Logout and Role Indicator */}
          {authUser && (
            <div className="flex items-center gap-4">
              <div className="flex flex-col items-end text-right">
                <span className="text-xs font-semibold text-slate-200">{userProfile?.name || authUser.email?.split('@')[0]}</span>
                <span className="text-[9px] text-slate-400 font-mono">
                  {role === 'lecturer' ? '👨‍🏫 Lecturer' : '📱 Student'} • {authUser.email}
                </span>
              </div>
              <button
                onClick={handleSignOut}
                className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-rose-950/60 text-slate-300 hover:text-rose-400 border border-slate-800 hover:border-rose-900/60 text-xs font-medium transition-colors cursor-pointer"
                id="btn-sign-out"
              >
                Sign Out
              </button>
            </div>
          )}

        </div>
      </header>

      {/* FLOATING REAL-TIME SYSTEM STATUS ALERTS */}
      {alertMsg && (
        <div className="fixed bottom-6 right-6 z-50 animate-bounce">
          <div className={`flex items-center gap-3 px-5 py-3.5 rounded-xl shadow-2xl border backdrop-blur-md ${
            alertMsg.type === 'success' 
              ? 'bg-emerald-950/90 text-emerald-300 border-emerald-500/40 shadow-emerald-950/20' 
              : alertMsg.type === 'error'
              ? 'bg-rose-950/90 text-rose-300 border-rose-500/40 shadow-rose-950/20'
              : 'bg-slate-900/90 text-slate-300 border-slate-700/60 shadow-slate-950/30'
          }`}>
            <div className={`w-2.5 h-2.5 rounded-full ${
              alertMsg.type === 'success' ? 'bg-emerald-400 animate-pulse' : alertMsg.type === 'error' ? 'bg-rose-400' : 'bg-cyan-400'
            }`} />
            <span className="text-xs font-medium font-mono">{alertMsg.text}</span>
          </div>
        </div>
      )}

      {/* MAIN AUTHENTICATION PORTAL GATEWAY */}
      {isAuthChecking ? (
        <div className="flex-1 flex flex-col items-center justify-center py-20 gap-4">
          <RefreshCw className="w-10 h-10 text-emerald-400 animate-spin" />
          <p className="text-slate-400 text-sm font-mono">Verifying Strathmore Credentials...</p>
        </div>
      ) : !authUser ? (
        <div className="flex-1 flex items-center justify-center p-4 sm:p-6 z-10 relative">
          <div className="w-full max-w-md bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 shadow-2xl p-6 sm:p-8 space-y-6">
            
            {/* Logo and branding header in the Gating form */}
            <div className="flex flex-col items-center text-center space-y-3">
              {/* Strathmore Crest Shield Large */}
              <div className="relative w-16 h-16 flex items-center justify-center bg-gradient-to-b from-[#800020] to-[#4A0010] rounded-2xl border-2 border-amber-500/50 p-1 shadow-xl shadow-red-950/40">
                <div className="w-full h-full relative flex items-center justify-center overflow-hidden rounded-xl">
                  <div className="absolute inset-0 flex">
                    <div className="w-1/2 bg-[#800020]" />
                    <div className="w-1/2 bg-blue-900" />
                  </div>
                  <div className="absolute bottom-0 inset-x-0 h-1/3 bg-amber-400" />
                  <div className="z-10 bg-slate-950/90 p-1.5 rounded-lg border border-amber-400/40">
                    <Award className="w-6 h-6 text-amber-400 animate-pulse" />
                  </div>
                </div>
              </div>
              <div>
                <h2 className="text-xl font-black tracking-wider text-white uppercase font-sans">Strathmore</h2>
                <p className="text-xs text-amber-400 font-bold uppercase tracking-widest font-mono">University Portal</p>
                <div className="mt-2 flex items-center justify-center gap-2">
                  <div className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse" />
                  <p className="text-[11px] text-emerald-400 font-mono tracking-wider uppercase">Attendance Radar Gateway</p>
                </div>
              </div>
            </div>

            {/* Form Mode Toggle */}
            <div className="flex bg-slate-950 p-1 rounded-xl border border-slate-800 shadow-inner">
              <button
                type="button"
                onClick={() => { setAuthMode('signin'); setAuthEmail(''); setAuthPassword(''); }}
                className={`flex-1 text-center py-2 rounded-lg text-xs font-semibold transition-all duration-300 ${
                  authMode === 'signin'
                    ? 'bg-gradient-to-r from-amber-500 to-amber-600 text-slate-950 shadow-md font-bold'
                    : 'text-slate-400 hover:text-white'
                }`}
                id="btn-auth-mode-signin"
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => { setAuthMode('signup'); setAuthEmail(''); setAuthPassword(''); }}
                className={`flex-1 text-center py-2 rounded-lg text-xs font-semibold transition-all duration-300 ${
                  authMode === 'signup'
                    ? 'bg-gradient-to-r from-amber-500 to-amber-600 text-slate-950 shadow-md font-bold'
                    : 'text-slate-400 hover:text-white'
                }`}
                id="btn-auth-mode-signup"
              >
                Register
              </button>
              <button
                type="button"
                onClick={() => { setAuthMode('forgot'); setAuthEmail(''); setAuthPassword(''); }}
                className={`flex-1 text-center py-2 rounded-lg text-xs font-semibold transition-all duration-300 ${
                  authMode === 'forgot'
                    ? 'bg-gradient-to-r from-amber-500 to-amber-600 text-slate-950 shadow-md font-bold'
                    : 'text-slate-400 hover:text-white'
                }`}
                id="btn-auth-mode-forgot"
              >
                Gmail Recovery
              </button>
            </div>

            {/* Input Form */}
            <form onSubmit={authMode === 'forgot' ? (e) => { e.preventDefault(); handleForgotPassword(); } : (authMode === 'signin' ? handleSignIn : handleSignUp)} className="space-y-4">
              {authMode === 'signup' && (
                <div className="space-y-1.5">
                  <label className="text-xs text-slate-400 font-medium">Full Name</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Michael Wainaina"
                    value={authName}
                    onChange={(e) => setAuthName(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-sm text-white placeholder-slate-600 focus:outline-none focus:border-amber-500 transition-colors"
                  />
                </div>
              )}

              {authMode === 'forgot' && (
                <div className="p-3.5 bg-amber-500/10 border border-amber-500/25 rounded-xl space-y-1.5">
                  <p className="text-xs text-amber-400 font-bold flex items-center gap-1.5">
                    <span>✉️</span> Gmail Password Recovery Mode
                  </p>
                  <p className="text-[11px] text-slate-300 leading-relaxed">
                    Provide your registered Strathmore email address below. We will send a secure password recovery link to your Gmail inbox immediately.
                  </p>
                </div>
              )}

              <div className="space-y-1.5">
                <label className="text-xs text-slate-400 font-medium">Strathmore Email Address</label>
                <input
                  type="email"
                  required
                  placeholder="e.g. name@strathmore.edu"
                  value={authEmail}
                  onChange={(e) => setAuthEmail(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-sm text-white placeholder-slate-600 focus:outline-none focus:border-amber-500 transition-colors"
                />
              </div>

              {authMode !== 'forgot' && (
                <div className="space-y-1.5">
                  <div className="flex justify-between items-center">
                    <label className="text-xs text-slate-400 font-medium">Secure Password</label>
                    {authMode === 'signin' && (
                      <button
                        type="button"
                        onClick={() => setAuthMode('forgot')}
                        className="text-[11px] text-amber-500 hover:text-amber-400 font-bold transition-colors"
                        id="btn-forgot-password"
                      >
                        Forgot Password?
                      </button>
                    )}
                  </div>
                  <input
                    type="password"
                    required
                    placeholder="••••••••"
                    value={authPassword}
                    onChange={(e) => setAuthPassword(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-sm text-white placeholder-slate-600 focus:outline-none focus:border-amber-500 transition-colors"
                  />
                </div>
              )}

              {authMode === 'signup' && (
                <div className="space-y-1.5">
                  <label className="text-xs text-slate-400 font-medium">Choose Portal Role</label>
                  <div className="grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => setAuthRole('student')}
                      className={`flex items-center justify-center gap-2 py-2.5 rounded-xl border text-xs font-semibold transition-all duration-300 ${
                        authRole === 'student'
                          ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/40 font-bold'
                          : 'bg-slate-950 border-slate-800 text-slate-400'
                      }`}
                    >
                      📱 Student Mode
                    </button>
                    <button
                      type="button"
                      onClick={() => setAuthRole('lecturer')}
                      className={`flex items-center justify-center gap-2 py-2.5 rounded-xl border text-xs font-semibold transition-all duration-300 ${
                        authRole === 'lecturer'
                          ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/40 font-bold'
                          : 'bg-slate-950 border-slate-800 text-slate-400'
                      }`}
                    >
                      👨‍🏫 Lecturer Mode
                    </button>
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={authLoading}
                className="w-full py-3 mt-2 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 text-slate-950 text-sm font-bold shadow-lg shadow-amber-500/10 hover:shadow-amber-500/20 active:scale-[0.98] transition-all flex items-center justify-center gap-2 disabled:opacity-55 disabled:scale-100"
              >
                {authLoading ? (
                  <RefreshCw className="w-4 h-4 animate-spin" />
                ) : authMode === 'signin' ? (
                  'Authorize Access'
                ) : authMode === 'signup' ? (
                  'Create Secure Account'
                ) : (
                  'Send Recovery Link to Gmail'
                )}
              </button>

              {authMode === 'forgot' && (
                <div className="text-center mt-2">
                  <button
                    type="button"
                    onClick={() => setAuthMode('signin')}
                    className="text-xs text-slate-400 hover:text-white transition-colors"
                  >
                    ← Back to Sign In
                  </button>
                </div>
              )}
            </form>

            {/* Quick Demo Access Credentials */}
            <div className="border-t border-slate-800/80 pt-4 mt-2 space-y-2.5">
              <div className="flex items-center gap-2 text-amber-500/90">
                <Info className="w-3.5 h-3.5" />
                <span className="text-[10px] font-bold uppercase tracking-wider font-mono">Demo Portals for Testing</span>
              </div>
              <div className="grid grid-cols-2 gap-2 text-[11px]">
                <button
                  type="button"
                  onClick={() => {
                    setAuthEmail('lecturer@strathmore.edu');
                    setAuthPassword('strathmore123');
                    setAuthMode('signin');
                  }}
                  className="bg-slate-950 hover:bg-slate-900 border border-slate-800/60 p-2 rounded-lg text-left text-slate-300 transition-colors"
                >
                  <p className="font-bold text-amber-400">👨‍🏫 Lecturer Portal</p>
                  <p className="text-[9px] text-slate-500 font-mono">lecturer@strathmore.edu</p>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthEmail('student@strathmore.edu');
                    setAuthPassword('strathmore123');
                    setAuthMode('signin');
                  }}
                  className="bg-slate-950 hover:bg-slate-900 border border-slate-800/60 p-2 rounded-lg text-left text-slate-300 transition-colors"
                >
                  <p className="font-bold text-emerald-400">📱 Student Device</p>
                  <p className="text-[9px] text-slate-500 font-mono">student@strathmore.edu</p>
                </button>
              </div>
              <p className="text-[9px] text-center text-slate-500 font-mono">Passwords: <span className="text-slate-400">strathmore123</span></p>
            </div>

          </div>
        </div>
      ) : (
        <main className="flex-1 w-full max-w-7xl mx-auto p-4 sm:p-6 z-10 relative">
          
          {loading ? (
            <div className="flex flex-col items-center justify-center py-20 gap-4">
              <RefreshCw className="w-10 h-10 text-emerald-400 animate-spin" />
              <p className="text-slate-400 text-sm font-mono">Synchronizing classroom databases...</p>
            </div>
          ) : (
            <>
              {/* ==================== 1. LECTURER PORTAL ==================== */}
              {isLecturer && (
                <div className="space-y-6">
                  
                  {/* LECTURER NAVIGATION */}
                  <div className="flex flex-wrap items-center justify-between gap-4 bg-slate-900/50 p-2 rounded-2xl border border-slate-900/80">
                    <div className="flex gap-1.5">
                    <button
                      onClick={() => setLecturerTab('dashboard')}
                      className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition-all ${
                        lecturerTab === 'dashboard'
                          ? 'bg-slate-800 text-emerald-400 border border-emerald-500/20 shadow-sm'
                          : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/30'
                      }`}
                      id="tab-dashboard"
                    >
                      <LayoutDashboard className="w-4 h-4" />
                      Lectures Dashboard
                    </button>
                    <button
                      onClick={() => setLecturerTab('sessions')}
                      className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold relative transition-all ${
                        lecturerTab === 'sessions'
                          ? 'bg-slate-800 text-emerald-400 border border-emerald-500/20 shadow-sm'
                          : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/30'
                      }`}
                      id="tab-sessions"
                    >
                      <RadarIcon className="w-4 h-4" />
                      Live BLE Radar
                      {activeSessions.length > 0 && (
                        <span className="absolute top-0 right-0 w-2.5 h-2.5 bg-emerald-400 border border-slate-900 rounded-full animate-ping" />
                      )}
                    </button>
                    <button
                      onClick={() => setLecturerTab('reports')}
                      className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition-all ${
                        lecturerTab === 'reports'
                          ? 'bg-slate-800 text-emerald-400 border border-emerald-500/20 shadow-sm'
                          : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/30'
                      }`}
                      id="tab-reports"
                    >
                      <FileText className="w-4 h-4" />
                      Faculty Reports
                    </button>
                    <button
                      onClick={() => setLecturerTab('lookup')}
                      className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition-all ${
                        lecturerTab === 'lookup'
                          ? 'bg-slate-800 text-emerald-400 border border-emerald-500/20 shadow-sm'
                          : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/30'
                      }`}
                      id="tab-lookup"
                    >
                      <UserSearch className="w-4 h-4" />
                      Student Lookup
                    </button>
                  </div>

                  {/* Quick stats on top */}
                  <div className="hidden md:flex items-center gap-4 text-xs text-slate-400 pr-2">
                    <div className="flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full bg-emerald-500" />
                      <span>{courses.length} Active Courses</span>
                    </div>
                    <div className="flex items-center gap-2 border-l border-slate-800 pl-4">
                      <span className="w-2 h-2 rounded-full bg-teal-500" />
                      <span>{lecturerGeneralStats.totalHeldSessions} Sessions Seeding</span>
                    </div>
                  </div>
                </div>

                {/* TAB CONTENT: DASHBOARD */}
                {lecturerTab === 'dashboard' && (
                  <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                    
                    {/* STAT CARDS ROW */}
                    <div className="col-span-1 lg:col-span-3 grid grid-cols-1 md:grid-cols-4 gap-4">
                      
                      <div className="bg-slate-900/60 border border-slate-900 p-5 rounded-2xl flex items-center justify-between group hover:border-slate-800 transition-all shadow-md">
                        <div>
                          <p className="text-slate-400 text-xs font-mono font-medium uppercase tracking-wider">Total Active Classes</p>
                          <h3 className="text-3xl font-extrabold mt-1.5 text-white">{courses.length}</h3>
                        </div>
                        <div className="w-12 h-12 rounded-xl bg-slate-950 flex items-center justify-center text-emerald-400 shadow-inner group-hover:scale-110 transition-transform">
                          <BookOpen className="w-5 h-5" />
                        </div>
                      </div>

                      <div className="bg-slate-900/60 border border-slate-900 p-5 rounded-2xl flex items-center justify-between group hover:border-slate-800 transition-all shadow-md">
                        <div>
                          <p className="text-slate-400 text-xs font-mono font-medium uppercase tracking-wider">Historical Lectures</p>
                          <h3 className="text-3xl font-extrabold mt-1.5 text-white">{lecturerGeneralStats.totalHeldSessions}</h3>
                        </div>
                        <div className="w-12 h-12 rounded-xl bg-slate-950 flex items-center justify-center text-cyan-400 shadow-inner group-hover:scale-110 transition-transform">
                          <Calendar className="w-5 h-5" />
                        </div>
                      </div>

                      <div className="bg-slate-900/60 border border-slate-900 p-5 rounded-2xl flex items-center justify-between group hover:border-slate-800 transition-all shadow-md">
                        <div>
                          <p className="text-slate-400 text-xs font-mono font-medium uppercase tracking-wider">Registered Students</p>
                          <h3 className="text-3xl font-extrabold mt-1.5 text-white">
                            {courses.reduce((sum, c) => sum + c.studentCount, 0)}
                          </h3>
                        </div>
                        <div className="w-12 h-12 rounded-xl bg-slate-950 flex items-center justify-center text-indigo-400 shadow-inner group-hover:scale-110 transition-transform">
                          <Users className="w-5 h-5" />
                        </div>
                      </div>

                      <div className="bg-slate-900/60 border border-slate-900 p-5 rounded-2xl flex items-center justify-between group hover:border-slate-800 transition-all shadow-md">
                        <div>
                          <p className="text-slate-400 text-xs font-mono font-medium uppercase tracking-wider">Active Radar Beacons</p>
                          <h3 className="text-3xl font-extrabold mt-1.5 text-emerald-400 flex items-center gap-2">
                            {lecturerGeneralStats.activeBeaconCount}
                            {lecturerGeneralStats.activeBeaconCount > 0 && (
                              <span className="w-3 h-3 rounded-full bg-emerald-400 animate-ping inline-block" />
                            )}
                          </h3>
                        </div>
                        <div className="w-12 h-12 rounded-xl bg-slate-950 flex items-center justify-center text-rose-400 shadow-inner group-hover:scale-110 transition-transform">
                          <RadarIcon className="w-5 h-5" />
                        </div>
                      </div>

                    </div>

                    {/* LIVE BROADCASTER CONTROLLER */}
                    <div className="lg:col-span-1 bg-slate-900/40 border border-slate-900 p-6 rounded-3xl space-y-5 relative overflow-hidden flex flex-col justify-between">
                      <div className="absolute top-0 right-0 w-32 h-32 bg-emerald-500/10 rounded-full blur-[40px] pointer-events-none" />
                      
                      <div className="space-y-4">
                        <div className="flex items-center justify-between">
                          <h3 className="text-base font-bold text-white flex items-center gap-2">
                            <Sliders className="w-4.5 h-4.5 text-emerald-400" />
                            Bluetooth Transmitter
                          </h3>
                          <span className="px-2 py-0.5 rounded bg-slate-800 text-[10px] font-mono text-slate-400 uppercase">Classroom BLE</span>
                        </div>
                        
                        <p className="text-slate-400 text-xs leading-relaxed">
                          Emit a high-frequency simulated Bluetooth Low Energy beacon in the classroom. Nearby students can scan and check in with a single click.
                        </p>

                        {lecturerActiveSession ? (
                          <div className="p-4 rounded-2xl bg-emerald-950/20 border border-emerald-500/20 space-y-3">
                            <div className="flex items-center justify-between">
                              <span className="text-[10px] uppercase font-mono text-emerald-400 tracking-wider">Active Signal</span>
                              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse-glowing" />
                            </div>
                            <div>
                              <p className="text-slate-400 text-[11px] font-mono">Course Code</p>
                              <p className="text-base font-extrabold text-white">{lecturerActiveSession.courseCode}</p>
                            </div>
                            <div className="grid grid-cols-2 gap-2">
                              <div>
                                <p className="text-slate-400 text-[11px] font-mono">Room</p>
                                <p className="text-xs font-semibold text-slate-200">{lecturerActiveSession.room}</p>
                              </div>
                              <div>
                                <p className="text-slate-400 text-[11px] font-mono">Security PIN</p>
                                <p className="text-sm font-black text-emerald-400 tracking-widest">{lecturerActiveSession.pin}</p>
                              </div>
                            </div>
                            <button
                              onClick={() => handleStopBeacon(lecturerActiveSession.id)}
                              className="w-full mt-2 bg-rose-950/50 hover:bg-rose-900 text-rose-300 border border-rose-500/30 text-xs font-bold py-2 px-3 rounded-xl transition-all"
                              id="btn-stop-session-widget"
                            >
                              Deactivate Beacon
                            </button>
                          </div>
                        ) : (
                          <div className="space-y-3.5">
                            <div>
                              <label className="block text-[11px] font-mono text-slate-400 uppercase tracking-wider mb-1">Select Class</label>
                              <select
                                value={activeSessionCourseId}
                                onChange={(e) => setActiveSessionCourseId(e.target.value)}
                                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-500"
                                id="select-active-class"
                              >
                                {courses.map(c => (
                                  <option key={c.id} value={c.id}>{c.code} - {c.name}</option>
                                ))}
                              </select>
                            </div>

                            <div className="grid grid-cols-2 gap-3">
                              <div>
                                <label className="block text-[11px] font-mono text-slate-400 uppercase tracking-wider mb-1">Room / Hall</label>
                                <input
                                  type="text"
                                  value={sessionRoom}
                                  onChange={(e) => setSessionRoom(e.target.value)}
                                  placeholder="Room 304"
                                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-500 font-medium"
                                  id="input-session-room"
                                />
                              </div>
                              <div>
                                <label className="block text-[11px] font-mono text-slate-400 uppercase tracking-wider mb-1">Timer (mins)</label>
                                <input
                                  type="number"
                                  value={sessionDuration}
                                  onChange={(e) => setSessionDuration(Number(e.target.value))}
                                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-500 font-medium"
                                  id="input-session-duration"
                                />
                              </div>
                            </div>

                            <button
                              onClick={handleStartBeacon}
                              disabled={isCreatingSession || courses.length === 0}
                              className="w-full bg-gradient-to-r from-emerald-500 to-teal-500 text-slate-950 hover:from-emerald-400 hover:to-teal-400 text-xs font-bold py-2.5 px-4 rounded-xl shadow-lg shadow-emerald-500/10 transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                              id="btn-start-beacon-widget"
                            >
                              <RadarIcon className="w-4 h-4 animate-pulse" />
                              Start Beacon Signal
                            </button>
                          </div>
                        )}
                      </div>

                      {/* CREATE NEW CLASS CARD COLLAPSIBLE */}
                      <div className="mt-6 pt-5 border-t border-slate-900/60">
                        {isAddingCourse ? (
                          <form onSubmit={handleCreateCourse} className="space-y-3">
                            <div className="flex items-center justify-between mb-1">
                              <h4 className="text-xs font-bold text-white uppercase tracking-wider">Create Course</h4>
                              <button
                                type="button"
                                onClick={() => setIsAddingCourse(false)}
                                className="text-slate-400 hover:text-white text-[10px] uppercase font-mono"
                              >
                                Cancel
                              </button>
                            </div>
                            <div className="grid grid-cols-3 gap-2">
                              <div className="col-span-1">
                                <input
                                  type="text"
                                  placeholder="CS101"
                                  value={newCourseCode}
                                  onChange={(e) => setNewCourseCode(e.target.value)}
                                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-2.5 py-2 text-xs text-white focus:outline-none focus:border-emerald-500 uppercase font-mono"
                                  required
                                  id="input-course-code"
                                />
                              </div>
                              <div className="col-span-2">
                                <input
                                  type="text"
                                  placeholder="App Development"
                                  value={newCourseName}
                                  onChange={(e) => setNewCourseName(e.target.value)}
                                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-2.5 py-2 text-xs text-white focus:outline-none focus:border-emerald-500"
                                  required
                                  id="input-course-name"
                                />
                              </div>
                            </div>
                            <div className="grid grid-cols-2 gap-2">
                              <div>
                                <input
                                  type="text"
                                  placeholder="Mon & Wed 10AM"
                                  value={newCourseSchedule}
                                  onChange={(e) => setNewCourseSchedule(e.target.value)}
                                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-2.5 py-2 text-xs text-white focus:outline-none"
                                  id="input-course-schedule"
                                />
                              </div>
                              <div>
                                <input
                                  type="number"
                                  placeholder="Enrolled (e.g. 24)"
                                  value={newCourseStudents}
                                  onChange={(e) => setNewCourseStudents(Number(e.target.value))}
                                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-2.5 py-2 text-xs text-white focus:outline-none"
                                  id="input-course-capacity"
                                />
                              </div>
                            </div>
                            <button
                              type="submit"
                              className="w-full bg-slate-800 hover:bg-slate-700 text-white border border-slate-700 text-xs font-semibold py-2 rounded-xl transition-all"
                              id="btn-create-course-submit"
                            >
                              Add Class Directory
                            </button>
                          </form>
                        ) : (
                          <button
                            onClick={() => setIsAddingCourse(true)}
                            className="w-full border border-dashed border-slate-800 hover:border-slate-700 hover:bg-slate-900/20 rounded-xl py-2.5 text-xs text-slate-400 flex items-center justify-center gap-2 transition-all"
                            id="btn-add-class-form"
                          >
                            <Plus className="w-4 h-4" />
                            Register New Class
                          </button>
                        )}
                      </div>

                    </div>

                    {/* LECTURES CATALOG & ENROLLED STUDENTS LIST */}
                    <div className="lg:col-span-2 bg-slate-900/40 border border-slate-900 p-6 rounded-3xl space-y-5">
                      <div className="flex items-center justify-between">
                        <h3 className="text-base font-bold text-white flex items-center gap-2">
                          <BookOpen className="w-4.5 h-4.5 text-emerald-400" />
                          Faculty Class Registries
                        </h3>
                        <span className="text-xs text-slate-400 font-mono bg-slate-900 px-2.5 py-1 rounded-lg border border-slate-800">
                          {courses.length} courses
                        </span>
                      </div>

                      <div className="space-y-3 max-h-[460px] overflow-y-auto pr-1">
                        {courses.map(course => (
                          <div 
                            key={course.id} 
                            className="p-4 rounded-2xl bg-slate-900/70 border border-slate-900/80 hover:border-slate-800 transition-all flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 group"
                          >
                            <div className="flex items-start gap-3.5">
                              <div className="w-11 h-11 rounded-xl bg-slate-950 flex flex-col items-center justify-center text-emerald-400 font-mono border border-slate-800/60 shadow-inner group-hover:border-emerald-500/20 group-hover:bg-slate-900 transition-all">
                                <span className="text-[10px] text-slate-500 leading-none">CODE</span>
                                <span className="text-xs font-bold mt-0.5 leading-none">{course.code}</span>
                              </div>
                              <div>
                                <h4 className="text-xs font-bold text-white group-hover:text-emerald-400 transition-colors">{course.name}</h4>
                                <div className="flex flex-wrap gap-x-3 gap-y-1 mt-1 text-[11px] text-slate-400 font-medium">
                                  <span className="flex items-center gap-1">
                                    <Clock className="w-3 h-3 text-slate-500" /> {course.schedule}
                                  </span>
                                  <span className="text-slate-600">|</span>
                                  <span className="flex items-center gap-1">
                                    <Users className="w-3 h-3 text-slate-500" /> {course.studentCount} Students Enrolled
                                  </span>
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center justify-end gap-2">
                              <button
                                onClick={() => {
                                  setActiveSessionCourseId(course.id);
                                  setLecturerTab('sessions');
                                }}
                                className="px-3.5 py-1.5 rounded-xl bg-slate-950 hover:bg-slate-900 text-[11px] font-bold text-emerald-400 border border-slate-800 hover:border-emerald-500/30 transition-all flex items-center gap-1.5"
                              >
                                <RadarIcon className="w-3.5 h-3.5 animate-pulse" />
                                Initiate Radar
                              </button>
                              <button
                                onClick={() => {
                                  setReportCourseId(course.id);
                                  setLecturerTab('reports');
                                }}
                                className="px-3.5 py-1.5 rounded-xl bg-slate-950 hover:bg-slate-900 text-[11px] font-bold text-slate-300 border border-slate-800 transition-all"
                              >
                                View Report
                              </button>
                            </div>
                          </div>
                        ))}

                        {courses.length === 0 && (
                          <div className="text-center py-12 text-slate-500">
                            No courses available. Click "Register New Class" above.
                          </div>
                        )}
                      </div>

                      {/* ACADEMIC BEACON EDUCATION CARD */}
                      <div className="p-4 rounded-2xl bg-slate-950 border border-slate-900 flex items-start gap-3.5">
                        <div className="p-2 rounded-xl bg-emerald-950/40 text-emerald-400 border border-emerald-500/10">
                          <Info className="w-4.5 h-4.5" />
                        </div>
                        <div className="space-y-1">
                          <p className="text-xs font-bold text-slate-200">How to test Attendance Radar:</p>
                          <p className="text-[11px] text-slate-400 leading-relaxed">
                            1. Pick a class and tap <strong className="text-emerald-400">"Initiate Radar"</strong> to broadcast its Bluetooth signal.<br />
                            2. Toggle to <strong className="text-emerald-400">"Student Device"</strong> at the top header, set your name, and scan for the active beacon signal!<br />
                            3. Enter the 4-digit security PIN on the student phone to instantly register your real-time check-in.
                          </p>
                        </div>
                      </div>

                    </div>

                  </div>
                )}

                {/* TAB CONTENT: LIVE SESSIONS (RADAR SCREEN) */}
                {lecturerTab === 'sessions' && (
                  <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                    
                    {/* RADAR SWEEP VISUALIZER */}
                    <div className="lg:col-span-1 bg-slate-900/40 border border-slate-900 p-6 rounded-3xl flex flex-col items-center justify-between gap-6 relative overflow-hidden">
                      <div className="absolute inset-0 bg-grid-pattern opacity-40 pointer-events-none" />
                      
                      <div className="w-full flex items-center justify-between z-10">
                        <div>
                          <span className="text-[9px] font-mono tracking-widest text-emerald-400 uppercase bg-emerald-950/30 border border-emerald-500/20 px-2 py-0.5 rounded-full">
                            TRANSMITTER ON
                          </span>
                        </div>
                        <span className="text-xs text-slate-400 font-mono flex items-center gap-1 bg-slate-950 px-2 py-1 rounded-lg border border-slate-900">
                          <Smartphone className="w-3.5 h-3.5 text-slate-500" />
                          BLE 4.2 Pro
                        </span>
                      </div>

                      {/* THE ACTIVE RADAR OR BLANK SCREEN */}
                      {lecturerActiveSession ? (
                        <div className="relative w-64 h-64 flex items-center justify-center my-4">
                          
                          {/* Outer concentric radar rings */}
                          <div className="absolute inset-0 rounded-full border border-emerald-500/10 animate-radar-pulse-1" />
                          <div className="absolute inset-4 rounded-full border border-emerald-500/10 animate-radar-pulse-2" />
                          <div className="absolute inset-10 rounded-full border border-emerald-500/15 animate-radar-pulse-3" />
                          
                          <div className="absolute inset-0 rounded-full border border-dashed border-emerald-500/20" />
                          <div className="absolute inset-16 rounded-full border border-emerald-500/25" />
                          <div className="absolute inset-28 rounded-full border border-emerald-500/30" />
                          
                          {/* Crosshairs */}
                          <div className="absolute top-0 bottom-0 left-1/2 w-[1px] bg-emerald-500/20 -translate-x-1/2" />
                          <div className="absolute left-0 right-0 top-1/2 h-[1px] bg-emerald-500/20 -translate-y-1/2" />
                          
                          {/* Sweep Line */}
                          <div className="absolute inset-0 rounded-full overflow-hidden animate-radar-sweep origin-center">
                            <div className="absolute top-0 left-1/2 right-0 bottom-1/2 bg-gradient-to-tr from-transparent via-emerald-500/15 to-emerald-500/40 origin-bottom-left skew-x-[30deg]" />
                          </div>

                          {/* Center Node */}
                          <div className="relative z-20 w-16 h-16 rounded-full bg-slate-950 border-2 border-emerald-400 flex flex-col items-center justify-center shadow-lg shadow-emerald-500/20 animate-pulse">
                            <RadarIcon className="w-6 h-6 text-emerald-400" />
                            <span className="text-[7px] font-mono font-bold text-emerald-400 tracking-wider">RADAR</span>
                          </div>

                          {/* Render nearby simulated active student dots based on RSSI */}
                          {lecturerActiveCheckins.map((chk, idx) => {
                            // Calculate random offsets from center based on simulated distance (scale distance to radius)
                            // We use stable deterministic offsets from ID string so dots don't jump around on re-renders
                            const charSum = chk.studentName.split('').reduce((acc, char) => acc + char.charCodeAt(0), 0);
                            const angle = (charSum + idx * 45) % 360;
                            const rad = (angle * Math.PI) / 180;
                            // Distance ranges 0.5 to 4.5 meters. Map to 32px to 110px radius
                            const radius = 32 + (chk.distance / 5) * 78;
                            const x = Math.cos(rad) * radius;
                            const y = Math.sin(rad) * radius;

                            return (
                              <div
                                key={chk.id}
                                className="absolute z-30 group transition-all duration-700"
                                style={{ transform: `translate(${x}px, ${y}px)` }}
                              >
                                <div className="w-4 h-4 rounded-full bg-emerald-400 border border-slate-950 flex items-center justify-center text-[7px] font-bold text-slate-950 cursor-pointer shadow-md hover:scale-125 transition-transform" />
                                <div className="absolute top-4 left-1/2 -translate-x-1/2 bg-slate-950/90 text-[8px] font-mono text-emerald-300 px-1 py-0.5 rounded border border-emerald-500/30 whitespace-nowrap opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none">
                                  {chk.studentName.split(' ')[0]} ({chk.distance}m)
                                </div>
                              </div>
                            );
                          })}

                        </div>
                      ) : (
                        <div className="w-64 h-64 rounded-full border border-slate-900/60 flex flex-col items-center justify-center gap-3 text-slate-500 text-center px-6">
                          <div className="w-12 h-12 rounded-full bg-slate-900/50 border border-slate-800 flex items-center justify-center text-slate-600">
                            <RadarIcon className="w-6 h-6" />
                          </div>
                          <p className="text-xs font-medium">Radar Transmitter Inactive</p>
                          <p className="text-[10px] text-slate-600">Select class and start active beacon below.</p>
                        </div>
                      )}

                      {/* STATS UNDER RADAR */}
                      <div className="w-full space-y-4 z-10">
                        {lecturerActiveSession ? (
                          <div className="bg-slate-950/80 p-4 rounded-2xl border border-slate-900/80 space-y-3">
                            <div className="flex items-center justify-between">
                              <span className="text-[10px] text-slate-400 font-mono">BROADCAST PIN</span>
                              <span className="text-[10px] text-emerald-400 font-mono flex items-center gap-1 bg-emerald-950/30 px-1.5 py-0.5 rounded">
                                <Shield className="w-3 h-3" /> Secure Check-In
                              </span>
                            </div>
                            <div className="text-center">
                              <h2 className="text-3xl font-black text-white tracking-widest leading-none my-1 font-mono bg-slate-900/50 py-2.5 rounded-xl border border-slate-900">
                                {lecturerActiveSession.pin}
                              </h2>
                              <p className="text-[10px] text-slate-400 mt-1.5 leading-relaxed">
                                Share this randomized OTP security pin with students in class to prevent remote attendance spoofing.
                              </p>
                            </div>
                            
                            {/* QR CODE JOIN */}
                            {lecturerActiveSession.qrToken && (
                              <div className="pt-3 border-t border-slate-900 flex flex-col items-center gap-2">
                                <span className="text-[10px] text-slate-400 font-mono flex items-center gap-1.5 self-start">
                                  <QrCodeIcon className="w-3.5 h-3.5 text-emerald-400" /> SCAN-TO-JOIN QR
                                </span>
                                <QrCode value={buildQrPayload(lecturerActiveSession.id, lecturerActiveSession.qrToken)} />
                                <p className="text-[10px] text-slate-400 text-center leading-relaxed">
                                  Students can scan this instead of using Bluetooth. The code refreshes every {QR_ROTATE_MS / 1000}s, so screenshots stop working.
                                </p>
                              </div>
                            )}

                            {/* DEMO TOOL PANEL TO SIMULATE SUDDEN ATTENDANCE */}
                            <div className="pt-2 border-t border-slate-900">
                              <button
                                onClick={handleSimulateCheckins}
                                className="w-full bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-300 hover:text-white text-[11px] font-bold py-2 rounded-xl transition-all flex items-center justify-center gap-1.5"
                                id="btn-simulate-checkins"
                              >
                                <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
                                Simulate student walk-ins
                              </button>
                            </div>

                            <button
                              onClick={() => handleStopBeacon(lecturerActiveSession.id)}
                              className="w-full bg-rose-950/40 text-rose-300 hover:bg-rose-900/50 border border-rose-500/20 text-xs font-bold py-2 px-4 rounded-xl transition-all"
                              id="btn-stop-session-screen"
                            >
                              Terminate Beacon & Lock Session
                            </button>
                          </div>
                        ) : (
                          <div className="bg-slate-950/40 p-4 rounded-2xl border border-slate-900/80 text-center space-y-3">
                            <p className="text-[11px] text-slate-400">
                              Select a class below to active live real-time Bluetooth Radar scanning.
                            </p>
                            <select
                              value={activeSessionCourseId}
                              onChange={(e) => setActiveSessionCourseId(e.target.value)}
                              className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
                              id="select-beacon-screen"
                            >
                              {courses.map(c => (
                                <option key={c.id} value={c.id}>{c.code} - {c.name}</option>
                              ))}
                            </select>
                            <button
                              onClick={handleStartBeacon}
                              className="w-full bg-gradient-to-r from-emerald-500 to-teal-500 text-slate-950 text-xs font-bold py-2 px-4 rounded-xl shadow-md"
                              id="btn-start-beacon-screen"
                            >
                              Activate Radar
                            </button>
                          </div>
                        )}
                      </div>

                    </div>

                    {/* LIVE STUDENT CHECK-INS PANEL */}
                    <div className="lg:col-span-2 bg-slate-900/40 border border-slate-900 p-6 rounded-3xl flex flex-col justify-between gap-5">
                      
                      <div className="space-y-4">
                        <div className="flex items-center justify-between">
                          <div>
                            <h3 className="text-base font-bold text-white flex items-center gap-2">
                              <Users className="w-4.5 h-4.5 text-emerald-400" />
                              Live Attendee Roster
                            </h3>
                            <p className="text-slate-400 text-xs mt-0.5 font-medium">
                              {lecturerActiveSession ? `Active course: ${lecturerActiveSession.courseName}` : 'No active broadcast'}
                            </p>
                          </div>
                          
                          <div className="text-right">
                            <span className="text-xl font-extrabold text-emerald-400 font-mono">
                              {lecturerActiveCheckins.length}
                            </span>
                            <span className="text-slate-500 text-xs font-medium">
                              {lecturerActiveSession ? ` / ${courses.find(c => c.id === lecturerActiveSession.courseId)?.studentCount || 24}` : ' active'}
                            </span>
                          </div>
                        </div>

                        {/* LIST OF CURRENTLY CHECKED IN */}
                        <div className="space-y-2.5 max-h-[420px] overflow-y-auto pr-1">
                          
                          {lecturerActiveCheckins.map((chk, idx) => (
                            <div 
                              key={chk.id}
                              className="p-3 rounded-2xl bg-slate-950 border border-slate-900 hover:border-slate-800 transition-all flex items-center justify-between gap-4 animate-fade-in"
                            >
                              <div className="flex items-center gap-3">
                                {/* Simulated Avatar */}
                                <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-slate-800 to-slate-900 flex items-center justify-center border border-slate-800 text-slate-300 font-extrabold text-xs">
                                  {chk.studentName.split(' ').map(n => n[0]).join('')}
                                </div>
                                <div>
                                  <h4 className="text-xs font-bold text-slate-200">{chk.studentName}</h4>
                                  <p className="text-[10px] text-slate-500 font-medium mt-0.5">{chk.studentEmail}</p>
                                </div>
                              </div>

                              <div className="flex items-center gap-4">
                                {/* Bluetooth telemetry metrics */}
                                <div className="text-right hidden sm:block">
                                  <p className="text-[10px] font-mono text-slate-400 flex items-center gap-1 justify-end">
                                    <Wifi className="w-3.5 h-3.5 text-emerald-400" />
                                    {chk.rssi} dBm
                                  </p>
                                  <p className="text-[9px] font-mono text-slate-500 mt-0.5">Approx. {chk.distance} meters</p>
                                </div>

                                <div className="flex flex-col items-end gap-1">
                                  <span className="px-2.5 py-1 rounded-lg bg-emerald-950/40 text-emerald-400 text-[10px] font-mono font-bold border border-emerald-500/20 flex items-center gap-1">
                                    <Check className="w-3 h-3" /> Checked-In
                                  </span>
                                  <span className="text-[9px] text-slate-500 font-mono">
                                    {chk.timestamp?.toDate ? chk.timestamp.toDate().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : 'Just now'}
                                  </span>
                                </div>
                              </div>
                            </div>
                          ))}

                          {lecturerActiveCheckins.length === 0 && (
                            <div className="flex flex-col items-center justify-center py-16 gap-3 text-slate-500">
                              <div className="w-10 h-10 rounded-full bg-slate-900/40 border border-slate-800 flex items-center justify-center text-slate-600 animate-pulse">
                                <RadarIcon className="w-5 h-5" />
                              </div>
                              <div className="text-center">
                                <p className="text-xs font-bold text-slate-400">Waiting for first classroom ping...</p>
                                <p className="text-[10px] text-slate-500 mt-1 leading-relaxed">
                                  Once students open the App and scan for your BLE beacon,<br />
                                  their attendance check-ins will sync instantly here.
                                </p>
                              </div>
                            </div>
                          )}

                        </div>
                      </div>

                      {/* EXCELLENT ATTENDEES EXTRA CARDS */}
                      <div className="p-4 rounded-2xl bg-slate-950 border border-slate-900 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs">
                        <div className="flex items-center gap-2">
                          <Shield className="w-4.5 h-4.5 text-emerald-400" />
                          <span className="text-slate-400 leading-normal">
                            Using anti-spoofing rolling BLE beacon technology. Student range validated using signal RSSI values.
                          </span>
                        </div>
                      </div>

                    </div>

                  </div>
                )}

                {/* TAB CONTENT: STUDENT LOOKUP (lecturer only) */}
                {lecturerTab === 'lookup' && (
                  <div className="space-y-5">
                    <div className="bg-slate-900/40 border border-slate-900 p-5 rounded-3xl space-y-4">
                      <div className="flex items-center justify-between gap-3 flex-wrap">
                        <h3 className="text-sm font-bold text-white flex items-center gap-2">
                          <UserSearch className="w-4.5 h-4.5 text-emerald-400" />
                          Student Attendance Lookup
                        </h3>
                        <span className="text-[10px] font-mono text-amber-400 bg-amber-500/10 border border-amber-500/20 px-2 py-0.5 rounded-full flex items-center gap-1">
                          <Lock className="w-3 h-3" /> Lecturer only
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div className="sm:col-span-1">
                          <label className="block text-[10px] font-mono text-slate-400 uppercase tracking-wider mb-1">Course</label>
                          <select
                            value={lookupCourseId}
                            onChange={(e) => setLookupCourseId(e.target.value)}
                            className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2.5 text-xs text-white focus:outline-none focus:border-emerald-500"
                            id="lookup-course"
                          >
                            {courses.map(c => (
                              <option key={c.id} value={c.id}>{c.code} — {c.name}</option>
                            ))}
                          </select>
                        </div>
                        <div className="sm:col-span-2">
                          <label className="block text-[10px] font-mono text-slate-400 uppercase tracking-wider mb-1">Student name</label>
                          <div className="relative">
                            <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                            <input
                              type="text"
                              value={lookupQuery}
                              onChange={(e) => setLookupQuery(e.target.value)}
                              placeholder="Type a student's name…"
                              className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-9 pr-3 py-2.5 text-xs text-white placeholder-slate-600 focus:outline-none focus:border-emerald-500"
                              id="lookup-name"
                              autoComplete="off"
                            />
                          </div>
                        </div>
                      </div>

                      {lookupResults.courseCode && (
                        <p className="text-[11px] text-slate-400">
                          <strong className="text-slate-200">{lookupResults.courseCode}</strong> has had{' '}
                          <strong className="text-emerald-400">{lookupResults.totalHeld}</strong> completed class{lookupResults.totalHeld === 1 ? '' : 'es'}
                          {lookupResults.liveInProgress > 0 && ' (a live session is not counted until it ends)'}.
                        </p>
                      )}
                    </div>

                    {lookupLoading ? (
                      <div className="flex items-center justify-center gap-3 py-10 text-slate-400 text-xs font-mono">
                        <RefreshCw className="w-4 h-4 animate-spin text-emerald-400" /> Loading attendance records…
                      </div>
                    ) : !lookupQuery.trim() ? (
                      <div className="text-center py-10 text-slate-500 text-xs">
                        Type a student's name to see their total attendance percentage for this course.
                      </div>
                    ) : lookupResults.matches.length === 0 ? (
                      <div className="text-center py-10 text-slate-500 text-xs">
                        No student matching “{lookupQuery.trim()}” has attended a completed class in {lookupResults.courseCode || 'this course'}.
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {lookupResults.matches.map(st => {
                          const tone = st.percent >= 75
                            ? { text: 'text-emerald-400', bar: 'bg-emerald-400', chip: 'bg-emerald-950/30 border-emerald-500/20 text-emerald-400', label: 'Good standing' }
                            : st.percent >= 50
                            ? { text: 'text-amber-400', bar: 'bg-amber-400', chip: 'bg-amber-950/30 border-amber-500/20 text-amber-400', label: 'At risk' }
                            : { text: 'text-rose-400', bar: 'bg-rose-400', chip: 'bg-rose-950/30 border-rose-500/20 text-rose-400', label: 'Low attendance' };
                          return (
                            <div key={st.email || st.name} className="bg-slate-900/40 border border-slate-900 p-5 rounded-3xl space-y-4">
                              <div className="flex items-start justify-between gap-3">
                                <div className="min-w-0">
                                  <h4 className="text-sm font-bold text-white truncate">{st.name}</h4>
                                  <p className="text-[10px] text-slate-500 truncate">{st.email}</p>
                                </div>
                                <div className="text-right shrink-0">
                                  <p className={`text-3xl font-black font-mono leading-none ${tone.text}`}>{st.percent}%</p>
                                  <span className={`inline-block mt-1.5 text-[9px] font-mono px-1.5 py-0.5 rounded border ${tone.chip}`}>{tone.label}</span>
                                </div>
                              </div>

                              <div>
                                <div className="h-2 w-full bg-slate-950 rounded-full overflow-hidden border border-slate-900">
                                  <div className={`h-full ${tone.bar} transition-all duration-500`} style={{ width: `${Math.min(100, st.percent)}%` }} />
                                </div>
                                <p className="text-[11px] text-slate-400 mt-1.5">
                                  Attended <strong className="text-slate-200">{st.attended}</strong> of <strong className="text-slate-200">{lookupResults.totalHeld}</strong> classes
                                </p>
                              </div>

                              <div className="flex flex-wrap gap-1.5">
                                {st.sessions.map(sess => (
                                  <span
                                    key={sess.id}
                                    title={sess.present ? 'Present' : 'Absent'}
                                    className={`text-[9px] font-mono px-1.5 py-0.5 rounded border ${
                                      sess.present
                                        ? 'bg-emerald-950/30 border-emerald-500/20 text-emerald-400'
                                        : 'bg-slate-950 border-slate-800 text-slate-500 line-through'
                                    }`}
                                  >
                                    {sess.date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                                  </span>
                                ))}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {/* TAB CONTENT: FACULTY MONTHLY ATTENDANCE REPORTS */}
                {lecturerTab === 'reports' && (
                  <div className="space-y-6">
                    
                    {/* FILTER TOOLBAR */}
                    <div className="bg-slate-900/60 p-5 rounded-3xl border border-slate-900 flex flex-col sm:flex-row items-center justify-between gap-4">
                      
                      <div className="flex flex-col sm:flex-row items-center gap-3.5 w-full sm:w-auto">
                        <div className="w-full sm:w-56">
                          <label className="block text-[10px] font-mono text-slate-400 uppercase tracking-wider mb-1">Target Class Registry</label>
                          <select
                            value={reportCourseId}
                            onChange={(e) => setReportCourseId(e.target.value)}
                            className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
                            id="select-report-course"
                          >
                            {courses.map(c => (
                              <option key={c.id} value={c.id}>{c.code} - {c.name}</option>
                            ))}
                          </select>
                        </div>

                        <div className="w-full sm:w-44">
                          <label className="block text-[10px] font-mono text-slate-400 uppercase tracking-wider mb-1">Academic Month</label>
                          <input
                            type="month"
                            value={reportMonth}
                            onChange={(e) => setReportMonth(e.target.value)}
                            className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-1.5 text-xs text-white font-mono"
                            id="input-report-month"
                          />
                        </div>
                      </div>

                      <div className="flex gap-2.5 w-full sm:w-auto justify-end">
                        <button
                          onClick={handlePrintReport}
                          disabled={!reportMetrics || reportMetrics.totalSessions === 0}
                          className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold rounded-xl border border-slate-700 transition-all flex items-center justify-center gap-1.5 disabled:opacity-50"
                          id="btn-print-report"
                        >
                          <Download className="w-4 h-4" />
                          Export PDF
                        </button>
                      </div>

                    </div>

                    {/* REPORT MAIN BOARD */}
                    {reportMetrics && reportMetrics.totalSessions > 0 ? (
                      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6" id="faculty-report-printable">
                        
                        {/* GENERAL ANALYTICS SUMMARY PANEL */}
                        <div className="col-span-1 lg:col-span-3 grid grid-cols-1 md:grid-cols-4 gap-4">
                          
                          <div className="bg-slate-900/40 border border-slate-900 p-5 rounded-2xl">
                            <p className="text-slate-400 text-[11px] font-mono uppercase tracking-wider">Average Attendance</p>
                            <div className="flex items-baseline gap-2 mt-1">
                              <span className="text-3xl font-extrabold text-white">{reportMetrics.avgAttendanceRate}%</span>
                              <span className="text-emerald-400 text-xs font-mono flex items-center gap-0.5">
                                <TrendingUp className="w-3.5 h-3.5" /> High
                              </span>
                            </div>
                            <p className="text-[10px] text-slate-500 mt-1 font-medium">Of enrolled class student body</p>
                          </div>

                          <div className="bg-slate-900/40 border border-slate-900 p-5 rounded-2xl">
                            <p className="text-slate-400 text-[11px] font-mono uppercase tracking-wider">Lectures Held</p>
                            <div className="flex items-baseline gap-2 mt-1">
                              <span className="text-3xl font-extrabold text-white">{reportMetrics.totalSessions} sessions</span>
                            </div>
                            <p className="text-[10px] text-slate-500 mt-1 font-medium">In the selected month</p>
                          </div>

                          <div className="bg-slate-900/40 border border-slate-900 p-5 rounded-2xl">
                            <p className="text-slate-400 text-[11px] font-mono uppercase tracking-wider">Perfect Attendance</p>
                            <div className="flex items-baseline gap-2 mt-1">
                              <span className="text-3xl font-extrabold text-emerald-400">{reportMetrics.excellentAttendeesCount} students</span>
                            </div>
                            <p className="text-[10px] text-slate-500 mt-1 font-medium">&ge;90% lecture check-ins</p>
                          </div>

                          <div className="bg-slate-900/40 border border-slate-900 p-5 rounded-2xl">
                            <p className="text-slate-400 text-[11px] font-mono uppercase tracking-wider">Needs Attention</p>
                            <div className="flex items-baseline gap-2 mt-1">
                              <span className="text-3xl font-extrabold text-amber-500">{reportMetrics.lowAttendeesCount} students</span>
                            </div>
                            <p className="text-[10px] text-slate-500 mt-1 font-medium">&lt;75% attendance rate</p>
                          </div>

                        </div>

                        {/* WEEKLY SVG CHARTS */}
                        <div className="lg:col-span-1 bg-slate-900/40 border border-slate-900 p-6 rounded-3xl space-y-4">
                          <h3 className="text-xs font-bold text-white uppercase tracking-wider flex items-center gap-2">
                            <TrendingUp className="w-4 h-4 text-emerald-400" />
                            Class-By-Class Attendance
                          </h3>

                          {/* Beautiful direct SVG Chart for extreme React 19 compatibility */}
                          <div className="relative pt-4 pb-2">
                            <svg viewBox="0 0 240 140" className="w-full h-auto overflow-visible">
                              {/* Grid lines */}
                              <line x1="10" y1="20" x2="230" y2="20" stroke="#1e293b" strokeWidth="1" strokeDasharray="3" />
                              <line x1="10" y1="60" x2="230" y2="60" stroke="#1e293b" strokeWidth="1" strokeDasharray="3" />
                              <line x1="10" y1="100" x2="230" y2="100" stroke="#1e293b" strokeWidth="1" strokeDasharray="3" />
                              <line x1="10" y1="120" x2="230" y2="120" stroke="#334155" strokeWidth="1" />

                              {/* Bars */}
                              {reportMetrics.chartData.map((data, idx) => {
                                const barWidth = 16;
                                const maxBarHeight = 100;
                                const x = 20 + idx * (200 / Math.max(1, reportMetrics.chartData.length - 0.5));
                                const barHeight = (data.percentage / 100) * maxBarHeight;
                                const y = 120 - barHeight;

                                return (
                                  <g key={idx} className="group">
                                    <rect
                                      x={x}
                                      y={y}
                                      width={barWidth}
                                      height={barHeight}
                                      rx="3"
                                      fill="url(#emeraldGrad)"
                                      className="transition-all duration-300 hover:opacity-80 cursor-pointer"
                                    />
                                    {/* Data Labels */}
                                    <text
                                      x={x + barWidth / 2}
                                      y={y - 5}
                                      textAnchor="middle"
                                      fill="#10b981"
                                      fontSize="7px"
                                      fontFamily="monospace"
                                      fontWeight="bold"
                                    >
                                      {data.percentage}%
                                    </text>
                                    {/* X labels */}
                                    <text
                                      x={x + barWidth / 2}
                                      y="132"
                                      textAnchor="middle"
                                      fill="#64748b"
                                      fontSize="6px"
                                      fontFamily="monospace"
                                    >
                                      {data.label}
                                    </text>
                                  </g>
                                );
                              })}

                              {/* Gradients definition */}
                              <defs>
                                <linearGradient id="emeraldGrad" x1="0%" y1="0%" x2="0%" y2="100%">
                                  <stop offset="0%" stopColor="#10b981" stopOpacity="0.9" />
                                  <stop offset="100%" stopColor="#14b8a6" stopOpacity="0.3" />
                                </linearGradient>
                              </defs>
                            </svg>
                          </div>

                          <div className="p-3 bg-slate-950/60 rounded-xl border border-slate-900 text-[10px] text-slate-400 leading-relaxed font-mono">
                            <span className="text-white font-bold">Chart Insights:</span> Graph shows attendance fluctuation dynamically calculated from Bluetooth beacon synchronization logs over June 2026.
                          </div>
                        </div>

                        {/* FULL STUDENT ROSTER SUMMARY TAB */}
                        <div className="lg:col-span-2 bg-slate-900/40 border border-slate-900 p-6 rounded-3xl space-y-4">
                          <div className="flex items-center justify-between">
                            <h3 className="text-xs font-bold text-white uppercase tracking-wider flex items-center gap-2">
                              <Users className="w-4 h-4 text-emerald-400" />
                              Student Attendance Matrix ({reportMetrics.studentList.length})
                            </h3>
                            <span className="text-[10px] font-mono text-slate-500">Lectures Held: {reportMetrics.totalSessions}</span>
                          </div>

                          {/* MATRIX TABLE */}
                          <div className="overflow-x-auto">
                            <table className="w-full text-left border-collapse">
                              <thead>
                                <tr className="border-b border-slate-900 text-[10px] font-mono text-slate-400 uppercase tracking-wider pb-2">
                                  <th className="py-2.5 font-bold">Student Name</th>
                                  <th className="py-2.5 font-bold">Verified Email</th>
                                  <th className="py-2.5 font-bold text-center">Attended</th>
                                  <th className="py-2.5 font-bold text-right">Radar Rate</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-900/60 text-xs">
                                {reportMetrics.studentList.map((std, idx) => {
                                  // Determine visual color badge for rate
                                  let rateColor = 'text-slate-400 bg-slate-950/40 border-slate-900';
                                  if (std.rate >= 90) rateColor = 'text-emerald-400 bg-emerald-950/20 border-emerald-500/20';
                                  else if (std.rate < 75) rateColor = 'text-amber-400 bg-amber-950/20 border-amber-500/20';

                                  return (
                                    <tr key={idx} className="hover:bg-slate-900/20 transition-colors">
                                      <td className="py-3 font-semibold text-slate-200">{std.name}</td>
                                      <td className="py-3 font-mono text-slate-400 text-[11px]">{std.email}</td>
                                      <td className="py-3 text-center font-mono font-bold text-slate-300">
                                        {std.attended} <span className="text-slate-600">/</span> {reportMetrics.totalSessions}
                                      </td>
                                      <td className="py-3 text-right">
                                        <span className={`inline-block px-2 py-0.5 rounded-md border text-[11px] font-mono font-bold ${rateColor}`}>
                                          {std.rate}%
                                        </span>
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>

                        </div>

                      </div>
                    ) : (
                      <div className="bg-slate-900/20 rounded-3xl border border-slate-900 border-dashed py-16 text-center text-slate-500 flex flex-col items-center justify-center gap-3">
                        <div className="w-12 h-12 rounded-full bg-slate-900/60 border border-slate-800 flex items-center justify-center text-slate-600">
                          <FileText className="w-5 h-5" />
                        </div>
                        <div>
                          <p className="text-sm font-bold text-slate-400">No session logs detected for this month</p>
                          <p className="text-xs text-slate-500 mt-1 max-w-sm leading-relaxed mx-auto">
                            Lectures for {reportMonth} on the selected course haven't been compiled yet. Start a session in the "Lectures Dashboard" or "Live BLE Radar" tabs to log attendance.
                          </p>
                        </div>
                      </div>
                    )}

                  </div>
                )}

              </div>
            )}

            {/* ==================== 2. STUDENT DEVICE PORTAL ==================== */}
            {role === 'student' && (
              <div className="max-w-md mx-auto space-y-6">
                
                {/* PROFILE CONFIGURATION CARD (REQUIRED FIRST) */}
                <div className="bg-slate-900/40 border border-slate-900 p-6 rounded-3xl relative overflow-hidden">
                  <div className="absolute top-0 right-0 w-32 h-32 bg-emerald-500/5 rounded-full blur-[40px] pointer-events-none" />
                  
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="text-sm font-bold text-white flex items-center gap-2">
                      <Smartphone className="w-4.5 h-4.5 text-emerald-400" />
                      Classroom Beacon Receiver
                    </h3>
                    <span className="px-2 py-0.5 rounded bg-slate-800 text-[9px] font-mono text-slate-400 uppercase">Profile Settings</span>
                  </div>

                  {isProfileSaved ? (
                    <div className="flex items-center justify-between gap-4 bg-slate-950/60 p-4 rounded-2xl border border-slate-900">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-emerald-500/20 to-teal-500/20 border border-emerald-500/20 flex items-center justify-center text-emerald-400 text-sm font-bold shadow-inner">
                          {studentName.split(' ').map(n => n[0]).join('')}
                        </div>
                        <div>
                          <h4 className="text-xs font-bold text-white">{studentName}</h4>
                          <p className="text-[10px] text-slate-500 font-medium mt-0.5">{studentEmail}</p>
                          <p className="text-[9px] text-slate-600 font-mono mt-0.5">Device: {studentDevice}</p>
                        </div>
                      </div>
                      <button
                        onClick={() => setIsProfileSaved(false)}
                        className="text-[10px] font-mono text-slate-500 hover:text-emerald-400 uppercase"
                        id="btn-edit-student-profile"
                      >
                        Edit
                      </button>
                    </div>
                  ) : (
                    <form onSubmit={handleSaveProfile} className="space-y-3">
                      <p className="text-[11px] text-slate-400 mb-2 leading-relaxed">
                        Configure your student credentials to pair with lecturer Bluetooth transmitters seamlessly.
                      </p>
                      
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[10px] font-mono text-slate-400 uppercase tracking-wider mb-1">Full Name</label>
                          <input
                            type="text"
                            placeholder="Mark Wainaina"
                            value={studentName}
                            onChange={(e) => setStudentName(e.target.value)}
                            className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-500"
                            required
                            id="student-input-name"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-mono text-slate-400 uppercase tracking-wider mb-1">Student Email</label>
                          <input
                            type="email"
                            placeholder="mark@university.edu"
                            value={studentEmail}
                            onChange={(e) => setStudentEmail(e.target.value)}
                            className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-500 font-medium"
                            required
                            id="student-input-email"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[10px] font-mono text-slate-400 uppercase tracking-wider mb-1">Device Model</label>
                          <input
                            type="text"
                            placeholder="iPhone 15 Pro"
                            value={studentDevice}
                            onChange={(e) => setStudentDevice(e.target.value)}
                            className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-500"
                            id="student-input-device"
                          />
                        </div>
                        <div className="flex items-end">
                          <button
                            type="submit"
                            className="w-full bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold py-2 rounded-xl transition-all border border-slate-700"
                            id="student-save-profile"
                          >
                            Save Credentials
                          </button>
                        </div>
                      </div>
                    </form>
                  )}

                </div>

                {/* THE RADAR CHECK-IN INTERACTIVE COMPONENT (JUST A TAP!) */}
                {isProfileSaved && (
                  <div className="bg-slate-900/40 border border-slate-900 p-6 rounded-3xl flex flex-col items-center gap-5 relative overflow-hidden">
                    <div className="absolute inset-0 bg-grid-pattern opacity-40 pointer-events-none" />

                    {/* JOIN METHOD TOGGLE: Bluetooth or QR */}
                    {!isScanning && !checkInSuccess && !selectedBeaconToCheckin && (
                      <div className="relative z-10 flex w-full bg-slate-950 p-1 rounded-xl border border-slate-800">
                        <button
                          onClick={() => setCheckInMode('bluetooth')}
                          className={`flex-1 flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-semibold transition-all ${
                            checkInMode === 'bluetooth' ? 'bg-slate-800 text-emerald-400 shadow-sm' : 'text-slate-400 hover:text-white'
                          }`}
                          id="btn-mode-bluetooth"
                        >
                          <Bluetooth className="w-3.5 h-3.5" /> Bluetooth
                        </button>
                        <button
                          onClick={() => setCheckInMode('qr')}
                          className={`flex-1 flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-semibold transition-all ${
                            checkInMode === 'qr' ? 'bg-slate-800 text-emerald-400 shadow-sm' : 'text-slate-400 hover:text-white'
                          }`}
                          id="btn-mode-qr"
                        >
                          <QrCodeIcon className="w-3.5 h-3.5" /> Scan QR
                        </button>
                      </div>
                    )}
                    
                    {/* Pulsing signal search visualizer */}
                    {isScanning ? (
                      <div className="relative w-48 h-48 flex items-center justify-center my-2">
                        <div className="absolute inset-0 rounded-full border border-emerald-500/20 animate-ripple" />
                        <div className="absolute inset-8 rounded-full border border-emerald-500/30 animate-radar-pulse-2" />
                        
                        <div className="w-24 h-24 rounded-full bg-slate-950 border border-emerald-500/30 flex flex-col items-center justify-center shadow-lg relative z-10">
                          <RadarIcon className="w-8 h-8 text-emerald-400 animate-spin" style={{ animationDuration: '3s' }} />
                          <span className="text-[9px] font-mono text-emerald-400 mt-1 font-bold animate-pulse">SCANNING BLE</span>
                        </div>
                      </div>
                    ) : checkInSuccess ? (
                      <div className="flex flex-col items-center text-center py-6 space-y-4">
                        <div className="w-16 h-16 rounded-full bg-emerald-500/10 border-2 border-emerald-400 flex items-center justify-center text-emerald-400 animate-bounce">
                          <CheckCircle className="w-8 h-8" />
                        </div>
                        <div>
                          <h3 className="text-lg font-black text-white">Checked-In Successfully!</h3>
                          <p className="text-slate-400 text-xs mt-1">
                            Your Bluetooth signature for <strong className="text-emerald-400">{checkInSuccess}</strong> was registered.
                          </p>
                        </div>
                        <button
                          onClick={() => setCheckInSuccess(null)}
                          className="px-5 py-1.5 rounded-xl bg-slate-950 border border-slate-800 text-xs font-semibold text-slate-300 hover:text-white transition-all"
                          id="btn-scan-again"
                        >
                          Scan Again
                        </button>
                      </div>
                    ) : selectedBeaconToCheckin ? (
                      <div className="w-full space-y-4">
                        <div className="text-center space-y-1">
                          <span className="text-[10px] font-mono uppercase bg-slate-950 px-2.5 py-1 rounded-md border border-slate-800 text-emerald-400 font-bold">
                            Security Verification
                          </span>
                          <h4 className="text-base font-extrabold text-white pt-2">
                            Pairing with {selectedBeaconToCheckin.courseCode}
                          </h4>
                          <p className="text-[11px] text-slate-400">
                            Enter the 4-digit security PIN displayed on the lecturer's screen.
                          </p>
                        </div>

                        {/* PIN Inputs */}
                        <div className="flex justify-center gap-3.5 py-3">
                          {pinInputs.map((digit, idx) => (
                            <input
                              key={idx}
                              id={`pin-${idx}`}
                              type="text"
                              maxLength={1}
                              value={digit}
                              onChange={(e) => handlePinChange(idx, e.target.value)}
                              className="w-12 h-14 bg-slate-950 border-2 border-slate-800 focus:border-emerald-400 rounded-xl text-center text-xl font-black text-emerald-400 focus:outline-none transition-all font-mono shadow-inner"
                              required
                            />
                          ))}
                        </div>

                        <div className="grid grid-cols-2 gap-3.5">
                          <button
                            onClick={() => {
                              setSelectedBeaconToCheckin(null);
                              setPinInputs(['', '', '', '']);
                            }}
                            className="w-full bg-slate-950 hover:bg-slate-900 text-slate-400 text-xs font-bold py-2.5 rounded-xl border border-slate-800 transition-all"
                            id="btn-pin-cancel"
                          >
                            Cancel
                          </button>
                          <button
                            onClick={handleCheckInSubmit}
                            disabled={checkingIn}
                            className="w-full bg-gradient-to-r from-emerald-500 to-teal-500 text-slate-950 text-xs font-black py-2.5 rounded-xl shadow-md cursor-pointer disabled:opacity-50"
                            id="btn-pin-submit"
                          >
                            {checkingIn ? 'Authenticating...' : 'Confirm Tap Check-In'}
                          </button>
                        </div>
                      </div>
                    ) : checkInMode === 'qr' ? (
                      <div className="relative z-10 w-full flex flex-col items-center text-center space-y-3">
                        <QrScanner onScan={handleQrScanned} />
                        <div className="space-y-1 max-w-xs mx-auto">
                          <h4 className="text-xs font-bold text-slate-200">Scan the lecturer's QR code</h4>
                          <p className="text-[11px] text-slate-400 leading-relaxed">
                            Point your camera at the code on the lecturer's screen. No PIN needed.
                          </p>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-col items-center text-center space-y-5">
                        
                        {/* BIG TAP TRIGGER COMPONENT */}
                        <button
                          onClick={handleStartScan}
                          className="w-36 h-36 rounded-full bg-gradient-to-tr from-emerald-500 to-teal-400 p-1 shadow-lg shadow-emerald-500/20 hover:shadow-emerald-500/35 transition-all hover:scale-105 active:scale-95 duration-300 relative group cursor-pointer"
                          id="btn-big-radar-tap"
                        >
                          <div className="w-full h-full bg-slate-950 rounded-full flex flex-col items-center justify-center relative overflow-hidden">
                            <div className="absolute inset-0 rounded-full bg-emerald-500/5 group-hover:bg-emerald-500/10 transition-colors" />
                            <RadarIcon className="w-11 h-11 text-emerald-400 group-hover:animate-pulse transition-transform" />
                            <span className="text-xs font-black text-emerald-400 tracking-wider font-mono mt-1.5 uppercase">TAP RADAR</span>
                          </div>
                          
                          {/* Outer concentric pulsing rings */}
                          <div className="absolute -inset-2 rounded-full border border-emerald-500/10 group-hover:animate-ping pointer-events-none" />
                        </button>

                        <div className="space-y-1 max-w-xs mx-auto">
                          <h4 className="text-xs font-bold text-slate-200">Just a single Tap!</h4>
                          <p className="text-[11px] text-slate-400 leading-relaxed">
                            Click the radar above to search for nearby Bluetooth beacons broadcasted by your lecturer. Make sure you are in the classroom.
                          </p>
                        </div>

                      </div>
                    )}

                    {/* DISCOVERED CLASSROOM BEACONS LIST */}
                    {checkInMode === 'bluetooth' && foundBeacons.length > 0 && !selectedBeaconToCheckin && !checkInSuccess && (
                      <div className="w-full space-y-3 mt-3 pt-4 border-t border-slate-900/60">
                        <div className="flex items-center justify-between">
                          <h4 className="text-[11px] font-mono text-slate-400 uppercase tracking-wider">Discovered Classroom Beacons</h4>
                          <span className="text-[10px] font-mono text-emerald-400 animate-pulse flex items-center gap-1 bg-emerald-950/40 px-1.5 py-0.5 rounded">
                            <Wifi className="w-3 h-3" /> Live pings
                          </span>
                        </div>

                        <div className="space-y-2.5 max-h-48 overflow-y-auto">
                          {foundBeacons.map(beacon => (
                            <div
                              key={beacon.id}
                              className="p-3 bg-slate-950 rounded-xl border border-slate-900 flex items-center justify-between gap-3 hover:border-emerald-500/30 transition-all group"
                            >
                              <div>
                                <h4 className="text-xs font-bold text-white group-hover:text-emerald-400 transition-colors">
                                  {beacon.courseCode} - {beacon.courseName}
                                </h4>
                                <div className="flex items-center gap-2 text-[10px] text-slate-500 font-medium mt-0.5">
                                  <span>Room: {beacon.room}</span>
                                  <span>•</span>
                                  <span className="flex items-center gap-0.5 text-slate-400">
                                    <Smartphone className="w-3 h-3 text-slate-500" /> Prox: {beacon.distance}m
                                  </span>
                                </div>
                              </div>

                              <button
                                onClick={() => setSelectedBeaconToCheckin(beacon)}
                                className="bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-[10px] font-extrabold px-3 py-1.5 rounded-lg transition-all"
                                id={`btn-join-beacon-${beacon.id}`}
                              >
                                Check-In
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                  </div>
                )}

                {/* PERSONAL CHECK-IN ARCHIVE/HISTORY */}
                {isProfileSaved && (
                  <div className="bg-slate-900/40 border border-slate-900 p-6 rounded-3xl space-y-4">
                    <div className="flex items-center justify-between">
                      <h3 className="text-xs font-bold text-white uppercase tracking-wider flex items-center gap-2">
                        <Award className="w-4.5 h-4.5 text-emerald-400" />
                        Your Attendance Streak
                      </h3>
                      <span className="text-[11px] font-mono text-emerald-400 bg-emerald-950/30 px-2 py-0.5 rounded-full border border-emerald-500/10 font-bold">
                        {studentHistory.length} classes attended
                      </span>
                    </div>

                    <div className="space-y-2.5 max-h-60 overflow-y-auto pr-1">
                      {studentHistory.map(hist => (
                        <div 
                          key={hist.id} 
                          className="p-3 bg-slate-950 rounded-xl border border-slate-900 flex items-center justify-between gap-3 text-xs"
                        >
                          <div>
                            <p className="font-bold text-slate-200">
                              {courses.find(c => c.id === hist.courseId)?.code || 'Course'} Verified Check-in
                            </p>
                            <p className="text-[10px] text-slate-500 mt-0.5">
                              {hist.timestamp?.toDate ? hist.timestamp.toDate().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : 'Today'}
                            </p>
                          </div>
                          <span className="px-2 py-0.5 rounded-lg bg-emerald-950/30 text-emerald-400 font-mono text-[10px] border border-emerald-500/20">
                            {hist.method === 'qr' ? 'Verified QR' : 'Verified BLE'}
                          </span>
                        </div>
                      ))}

                      {studentHistory.length === 0 && (
                        <div className="text-center py-6 text-slate-500 text-xs">
                          Your synchronized history is empty. Complete your first tap check-in!
                        </div>
                      )}
                    </div>

                  </div>
                )}

              </div>
            )}

          </>
        )}

      </main>
      )}

      {/* FOOTER */}
      <footer className="w-full max-w-7xl mx-auto px-4 py-6 mt-auto border-t border-slate-900/80 text-center text-[11px] text-slate-600 font-medium">
        <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3 justify-center sm:justify-start">
            <p>© 2026 Attendance Radar. Academic Bluetooth Broadcast Protocol. All Rights Reserved.</p>
          </div>
          <div className="flex gap-4 justify-center">
            <span className="hover:text-slate-400 cursor-pointer">Bluetooth Core Spec v5.3</span>
            <span>•</span>
            <span className="hover:text-slate-400 cursor-pointer">Firestore live-sync</span>
          </div>
        </div>
      </footer>

    </div>
  );
}
