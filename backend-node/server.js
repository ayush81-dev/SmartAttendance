const express = require('express');
const cors = require('cors');
const QRCode = require('qrcode');
const db = require('./config/db');

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static('public'));

// Test route - to check if server is running
app.get('/', (req, res) => {
  res.send('SmartAttendance backend is running!');
});

// Route to add a new student to the database
app.post('/add-student', (req, res) => {
  const { name, roll_no } = req.body;

  if (!name || !roll_no) {
    return res.status(400).json({ error: 'Name and roll number are required' });
  }

  const query = 'INSERT INTO students (name, roll_no) VALUES (?, ?)';
  db.query(query, [name, roll_no], (err, result) => {
    if (err) {
      return res.status(500).json({ error: 'Failed to add student', details: err.message });
    }
    res.json({ message: 'Student added successfully', studentId: result.insertId });
  });
});

// Route to get all students
app.get('/students', (req, res) => {
  const query = 'SELECT id, name, roll_no, created_at FROM students';
  db.query(query, (err, results) => {
    if (err) {
      return res.status(500).json({ error: 'Failed to fetch students' });
    }
    res.json(results);
  });
});

// Route to generate a QR code
app.get('/generate-qr/:studentId', async (req, res) => {
  const { studentId } = req.params;
  try {
    const qrData = `STUDENT-${studentId}-${Date.now()}`;
    const qrImage = await QRCode.toDataURL(qrData);
    res.json({ qrCode: qrImage, data: qrData });
  } catch (err) {
    res.status(500).json({ error: 'Failed to generate QR code' });
  }
});

// Route to mark attendance
// Called after both QR and Face verification succeed on the frontend
// Prevents duplicate attendance entries for the same student on the same day
app.post('/mark-attendance', (req, res) => {
  const { studentId, qrVerified, faceVerified } = req.body;

  if (!studentId) {
    return res.status(400).json({ error: 'studentId is required' });
  }

  const today = new Date().toISOString().split('T')[0];
  const now = new Date().toTimeString().split(' ')[0];
  const status = (qrVerified && faceVerified) ? 'present' : 'incomplete';

  const checkQuery = 'SELECT id FROM attendance WHERE student_id = ? AND date = ?';
  db.query(checkQuery, [studentId, today], (err, rows) => {
    if (err) {
      return res.status(500).json({ error: 'Database error', details: err.message });
    }

    if (rows.length > 0) {
      return res.status(409).json({ error: 'Attendance already marked for today' });
    }

    const insertQuery = `
      INSERT INTO attendance (student_id, date, time, qr_verified, face_verified, status)
      VALUES (?, ?, ?, ?, ?, ?)
    `;
    db.query(insertQuery, [studentId, today, now, !!qrVerified, !!faceVerified, status], (err, result) => {
      if (err) {
        return res.status(500).json({ error: 'Failed to mark attendance', details: err.message });
      }
      res.json({ message: `Attendance marked as ${status}`, attendanceId: result.insertId });
    });
  });
});

// Route to view attendance records
app.get('/attendance', (req, res) => {
  const query = `
    SELECT a.id, s.name, s.roll_no, a.date, a.time, a.qr_verified, a.face_verified, a.status
    FROM attendance a
    JOIN students s ON a.student_id = s.id
    ORDER BY a.date DESC, a.time DESC
  `;
  db.query(query, (err, results) => {
    if (err) {
      return res.status(500).json({ error: 'Failed to fetch attendance' });
    }
    res.json(results);
  });
});

const PORT = 3000;
app.listen(PORT, () => {
  console.log(`Server is running at http://localhost:${PORT}`);
});