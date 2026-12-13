require('dotenv').config();
const express = require('express');
const cors = require('cors');
const mongoose = require('mongoose');
const fs = require('fs').promises;
const path = require('path');

const app = express();
const PORT = process.env.PORT || 5000;
const USERS_FILE = path.join(__dirname, 'users.json');
const BOOKINGS_FILE = path.join(__dirname, 'bookings.json');
const MONGODB_URI =
  process.env.MONGODB_URI ||
  'mongodb+srv://denisabolohan_db_user:NBubpQUcgAXC0QwV@cluster0.1t88vku.mongodb.net/campus_sports?retryWrites=true&w=majority';

app.use(cors());
app.use(express.json());

const userSchema = new mongoose.Schema({
  userId: { type: Number, required: true, unique: true },
  nume: { type: String, required: true },
  email: { type: String, required: true, unique: true },
  parola: { type: String, required: true },
  rol: { type: String, default: 'Student' },
  rezervariSaptamana: { type: Number, default: 0 },
});

const bookingSchema = new mongoose.Schema({
  bookingId: { type: Number, required: true, unique: true },
  userId: { type: Number, required: true },
  numeUtilizator: { type: String, required: true },
  emailUtilizator: { type: String, required: true },
  facilityId: { type: Number, required: true },
  numeFacilitate: { type: String, required: true },
  locatie: { type: String, default: '' },
  data: { type: String, required: true },
  intervalOrar: { type: String, required: true },
  status: { type: String, default: 'Activa' },
  tip: { type: String },
});

const User = mongoose.model('User', userSchema);
const Booking = mongoose.model('Booking', bookingSchema);

const syncInitialData = async () => {
  const usersCount = await User.countDocuments();
  if (usersCount === 0) {
    const usersData = JSON.parse(await fs.readFile(USERS_FILE, 'utf8'));
    await User.insertMany(usersData);
  }

  const bookingsCount = await Booking.countDocuments();
  if (bookingsCount === 0) {
    const bookingsData = JSON.parse(await fs.readFile(BOOKINGS_FILE, 'utf8'));
    await Booking.insertMany(bookingsData);
  }
};

// GET: Listă utilizatori
app.get('/api/users', async (req, res) => {
  try {
    const users = await User.find({}, { _id: 0, __v: 0 });
    res.json(users);
  } catch (err) {
    res.status(500).json({ error: 'Eroare la citirea utilizatorilor.' });
  }
});

// POST: Autentificare (Login)
app.post('/api/login', async (req, res) => {
  try {
    const { email, parola } = req.body;
    const user = await User.findOne({
      email: { $regex: new RegExp(`^${email}$`, 'i') },
      parola,
    }).lean();

    if (!user) {
      return res.status(401).json({ error: 'Email sau parolă incorectă.' });
    }

    const { parola: _, _id, __v, ...userFaraParola } = user;
    res.json({ message: 'Autentificare reușită!', user: userFaraParola });
  } catch (err) {
    res.status(500).json({ error: 'Eroare la autentificare.' });
  }
});

// POST: Înregistrare (Sign Up)
app.post('/api/register', async (req, res) => {
  try {
    const { nume, email, parola, rol } = req.body;

    if (!nume || !email || !parola) {
      return res.status(400).json({ error: 'Toate câmpurile sunt obligatorii.' });
    }

    if (!email.endsWith('.ro')) {
      return res.status(400).json({ error: 'Folosește un email instituțional (.ro).' });
    }

    const exists = await User.findOne({
      email: { $regex: new RegExp(`^${email}$`, 'i') },
    });

    if (exists) {
      return res.status(400).json({ error: 'Există deja un cont cu acest email.' });
    }

    const lastUser = await User.findOne().sort({ userId: -1 });
    const nextUserId = lastUser ? lastUser.userId + 1 : 1;

    const newUser = await User.create({
      userId: nextUserId,
      nume,
      email,
      parola,
      rol: rol || 'Student',
      rezervariSaptamana: 0,
    });

    const { parola: _, _id, __v, ...userFaraParola } = newUser.toObject();
    res.status(201).json({ message: 'Cont creat cu succes!', user: userFaraParola });
  } catch (err) {
    res.status(500).json({ error: 'Eroare la crearea contului.' });
  }
});

// GET: Toate rezervările (pentru Panoul de Administrare)
app.get('/api/bookings', async (req, res) => {
  try {
    const bookings = await Booking.find({}, { _id: 0, __v: 0 }).sort({ bookingId: 1 });
    res.json(bookings);
  } catch (err) {
    res.status(500).json({ error: 'Eroare la citirea rezervărilor.' });
  }
});

// PATCH: Anulare rezervare de către Admin
app.patch('/api/bookings/:id/cancel', async (req, res) => {
  try {
    const bookingId = parseInt(req.params.id, 10);
    const updatedBooking = await Booking.findOneAndUpdate(
      { bookingId },
      { $set: { status: 'Anulata' } },
      { new: true, projection: { _id: 0, __v: 0 } }
    );

    if (!updatedBooking) {
      return res.status(404).json({ error: 'Rezervarea nu a fost găsită.' });
    }

    res.json({
      message: 'Rezervarea a fost anulată cu succes.',
      booking: updatedBooking,
    });
  } catch (err) {
    res.status(500).json({ error: 'Eroare la anularea rezervării.' });
  }
});

// POST: Creare rezervare new
app.post('/api/bookings', async (req, res) => {
  try {
    const {
      userId,
      numeUtilizator,
      emailUtilizator,
      facilityId,
      numeFacilitate,
      locatie,
      data,
      intervalOrar,
    } = req.body;

    if (!userId || !facilityId || !data || !intervalOrar) {
      return res.status(400).json({ error: 'Toate câmpurile rezervării sunt obligatorii.' });
    }

    // 1. Verificăm dacă intervalul este deja ocupat la acea facilitate și dată
    const isOccupied = await Booking.findOne({
      facilityId,
      data,
      intervalOrar,
      status: 'Activa',
    });

    if (isOccupied) {
      return res.status(409).json({ error: 'Acest interval orar este deja ocupat.' });
    }

    // 2. Verificăm limita de maxim 3 rezervări active pe săptămână pentru utilizator
    const getWeekBounds = (dateString) => {
      const d = new Date(dateString + 'T00:00:00');
      const day = d.getDay();
      const diffToMonday = day === 0 ? -6 : 1 - day;
      const monday = new Date(d);
      monday.setDate(d.getDate() + diffToMonday);
      const sunday = new Date(monday);
      sunday.setDate(monday.getDate() + 6);
      return {
        start: monday.toISOString().split('T')[0],
        end: sunday.toISOString().split('T')[0],
      };
    };

    const { start, end } = getWeekBounds(data);
    const weeklyActiveBookings = await Booking.countDocuments({
      userId,
      status: 'Activa',
      data: { $gte: start, $lte: end },
    });

    if (weeklyActiveBookings >= 3) {
      return res.status(400).json({
        error: 'Ai atins limita de maxim 3 rezervări active pe săptămână.',
      });
    }

    // 3. Salvăm rezervarea nouă în baza de date
    const lastBooking = await Booking.findOne().sort({ bookingId: -1 });
    const nextBookingId = lastBooking ? lastBooking.bookingId + 1 : 1;

    const createdBooking = await Booking.create({
      bookingId: nextBookingId,
      userId,
      numeUtilizator,
      emailUtilizator,
      facilityId,
      numeFacilitate,
      locatie,
      data,
      intervalOrar,
      status: 'Activa',
    });

    const { _id, __v, ...newBooking } = createdBooking.toObject();
    res.status(201).json({
      message: 'Rezervarea a fost confirmată!',
      booking: newBooking,
    });
  } catch (err) {
    res.status(500).json({ error: 'Eroare la salvarea rezervării.' });
  }
});

// POST: Add interval de mentenanta (blocheaza slotul și anulează rezervarile suprapuse)
app.post('/api/maintenance', async (req, res) => {
  try {
    const {
      facilityId,
      numeFacilitate,
      locatie,
      data,
      intervalOrar,
      motiv,
      notite,
    } = req.body;

    if (!facilityId || !numeFacilitate || !data || !intervalOrar || !motiv) {
      return res.status(400).json({ error: 'Completează toate câmpurile obligatorii.' });
    }

    // 1. Verif daca exista deja mentenanta
    const alreadyMaintenance = await Booking.findOne({
      numeFacilitate,
      data,
      intervalOrar,
      status: 'Activa',
      tip: 'Mentenanta',
    });

    if (alreadyMaintenance) {
      return res.status(409).json({
        error: 'Există deja o mentenanță programată pe acest interval.',
      });
    }

    // 2. Anulam automat rezervarile 
    const cancelResult = await Booking.updateMany(
      {
        numeFacilitate,
        data,
        intervalOrar,
        status: 'Activa',
        tip: { $ne: 'Mentenanta' },
      },
      { $set: { status: 'Anulata' } }
    );

    // 3. Adaugam intrarea de mentenanta
    const titluMentenanta = notite?.trim()
      ? `Mentenanță - ${motiv} (${notite.trim()})`
      : `Mentenanță - ${motiv}`;

    const lastBooking = await Booking.findOne().sort({ bookingId: -1 });
    const nextBookingId = lastBooking ? lastBooking.bookingId + 1 : 1;

    const createdMaintenance = await Booking.create({
      bookingId: nextBookingId,
      userId: 0,
      numeUtilizator: titluMentenanta,
      emailUtilizator: 'admin@campus.ro',
      facilityId,
      numeFacilitate,
      locatie,
      data,
      intervalOrar,
      status: 'Activa',
      tip: 'Mentenanta',
    });

    const { _id, __v, ...newMaintenance } = createdMaintenance.toObject();
    res.status(201).json({
      message: 'Intervalul de mentenanță a fost blocat cu succes!',
      maintenance: newMaintenance,
      cancelledCount: cancelResult.modifiedCount,
    });
  } catch (err) {
    res.status(500).json({ error: 'Eroare la salvarea mentenanței.' });
  }
});

mongoose
  .connect(MONGODB_URI)
  .then(async () => {
    console.log('Conectat la MongoDB Atlas.');
    await syncInitialData();
    app.listen(PORT, () => {
      console.log(`Backend-ul rulează pe http://localhost:${PORT}`);
    });
  })
  .catch((err) => {
    console.error('Eroare conectare MongoDB:', err.message);
  });