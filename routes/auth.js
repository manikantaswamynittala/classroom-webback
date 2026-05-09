const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const User = require('../models/User');

const normalizeEmail = (email) => {
  if (!email || typeof email !== 'string') return '';
  return email.trim();
};

const escapeRegExp = (string) => {
  return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
};

const register = async (req, res) => {
  try {
    const { name, email, phone, password, role } = req.body;

    // Basic payload validation
    if (!name || !email || !phone || !password || !role) {
      return res.status(400).json({ message: 'Please provide name, email, phone, password, and role' });
    }

    // Check if user exists
    const existingUser = await User.findOne({ email: email.toLowerCase() });
    if (existingUser) {
      return res.status(400).json({ message: 'Email already registered. Please login or use a different email.' });
    }

    // Create user (password will be hashed by pre-save middleware)
    const user = new User({ name, email: email.toLowerCase(), phone, password, role });
    await user.save();

    res.status(201).json({ message: 'User registered successfully! Please login with your credentials.' });
  } catch (error) {
    console.error('Registration error:', error);
    
    // Mongoose validation error handling
    if (error.name === 'ValidationError') {
      const messages = Object.values(error.errors).map((err) => err.message);
      return res.status(400).json({ message: messages.join(', ') });
    }
    
    // Duplicate key error
    if (error.code === 11000) {
      const field = Object.keys(error.keyPattern)[0];
      return res.status(400).json({ message: `${field.charAt(0).toUpperCase() + field.slice(1)} already exists` });
    }
    
    res.status(500).json({ message: error.message || 'An error occurred during registration' });
  }
};

const login = async (req, res) => {
  try {
    const { email, password } = req.body;
    const normalizedEmail = normalizeEmail(email);

    if (!normalizedEmail || !password) {
      return res.status(400).json({ message: 'Email and password are required' });
    }

    const emailRegex = new RegExp(`^${escapeRegExp(normalizedEmail)}$`, 'i');

    // Find user and explicitly select password (case-insensitive email match)
    const user = await User.findOne({ email: emailRegex }).select('+password');
    if (!user) {
      return res.status(400).json({ message: 'Invalid credentials' });
    }

    // Check if user is active and account is active
    if (user.isActive === false || (user.accountStatus && user.accountStatus !== 'active')) {
      return res.status(400).json({ message: 'Account is inactive or suspended' });
    }

    // Check password
    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(400).json({ message: 'Invalid credentials' });
    }

    // Update last login
    user.lastLogin = new Date();
    await user.save({ validateBeforeSave: false });

    // Generate token
    const token = jwt.sign({ id: user._id }, process.env.JWT_SECRET, { expiresIn: '1h' });

    res.json({ 
      token, 
      user: { 
        id: user._id, 
        name: user.name, 
        email: user.email, 
        role: user.role, 
        profileImage: user.profileImage,
        classId: user.classId,
        class: user.class,
        schoolId: user.schoolId,
        school: user.school
      } 
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Get user profile
const getProfile = async (req, res) => {
  try {
    const user = await User.findById(req.user._id)
      .populate('enrolledCourses.course', 'title')
      .populate('createdCourses', 'title');

    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    // Calculate progress percentage for student
    let progressPercentage = 0;
    if (user.role === 'student' && user.enrolledCourses.length > 0) {
      const totalProgress = user.enrolledCourses.reduce((sum, enrollment) => sum + enrollment.progress, 0);
      progressPercentage = Math.round(totalProgress / user.enrolledCourses.length);
    }

    // Calculate total students for teacher
    let totalStudents = 0;
    if (user.role === 'teacher') {
      const courses = await require('../models/Course').find({ teacherId: user._id });
      totalStudents = courses.reduce((sum, course) => sum + course.enrolledStudents.length, 0);
    }

    const profileData = {
      ...user.toObject(),
      progressPercentage,
      totalStudents,
      joinedDate: user.createdAt,
      lastLogin: user.lastLogin
    };

    res.json(profileData);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Get user profile by ID
const getProfileById = async (req, res) => {
  try {
    const user = await User.findById(req.params.id)
      .populate('enrolledCourses.course', 'title')
      .populate('createdCourses', 'title');

    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    // Calculate progress percentage for student
    let progressPercentage = 0;
    if (user.role === 'student' && user.enrolledCourses.length > 0) {
      const totalProgress = user.enrolledCourses.reduce((sum, enrollment) => sum + enrollment.progress, 0);
      progressPercentage = Math.round(totalProgress / user.enrolledCourses.length);
    }

    const profileData = {
      ...user.toObject(),
      progressPercentage,
      joinedDate: user.createdAt,
      lastLogin: user.lastLogin
    };

    res.json(profileData);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Update user profile
const updateProfile = async (req, res) => {
  try {
    const user = await User.findById(req.user._id);

    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    const allowedFields = [
      'name', 'phone', 'bio', 'gender', 'dateOfBirth', 'address', 'city', 'state', 'country', 'pincode',
      'parentName', 'parentPhone', 'schoolCollege', 'classStandard', 'stream',
      'qualification', 'specialization', 'experience', 'skills', 'subjectsTeaching', 'certifications', 'linkedin',
      'department'
    ];

    // Handle profile image upload
    if (req.files && req.files.profileImage) {
      const profileImage = req.files.profileImage;
      const allowedTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/gif'];
      const maxSize = 5 * 1024 * 1024; // 5MB

      if (!allowedTypes.includes(profileImage.mimetype)) {
        return res.status(400).json({ message: 'Invalid image type. Only JPEG, PNG, and GIF are allowed' });
      }

      if (profileImage.size > maxSize) {
        return res.status(400).json({ message: 'Image size too large. Maximum 5MB allowed' });
      }

      const fileName = `profile-${Date.now()}-${profileImage.name}`;
      const uploadPath = `uploads/profiles/${fileName}`;

      const fs = require('fs');
      const path = require('path');
      const dir = path.dirname(uploadPath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }

      await profileImage.mv(uploadPath);
      req.body.profileImage = `/uploads/profiles/${fileName}`;
      allowedFields.push('profileImage');
    }

    // Handle resume upload for teachers
    if (req.files && req.files.resume && user.role === 'teacher') {
      const resume = req.files.resume;
      const allowedTypes = ['application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'];
      const maxSize = 10 * 1024 * 1024; // 10MB

      if (!allowedTypes.includes(resume.mimetype)) {
        return res.status(400).json({ message: 'Invalid resume type. Only PDF and DOC files are allowed' });
      }

      if (resume.size > maxSize) {
        return res.status(400).json({ message: 'Resume size too large. Maximum 10MB allowed' });
      }

      const fileName = `resume-${Date.now()}-${resume.name}`;
      const uploadPath = `uploads/resumes/${fileName}`;

      const fs = require('fs');
      const path = require('path');
      const dir = path.dirname(uploadPath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }

      await resume.mv(uploadPath);
      req.body.resume = `/uploads/resumes/${fileName}`;
      allowedFields.push('resume');
    }

    // Update only allowed fields
    allowedFields.forEach(field => {
      if (req.body[field] !== undefined) {
        user[field] = req.body[field];
      }
    });

    await user.save();

    res.json({ message: 'Profile updated successfully', user });
  } catch (error) {
    if (error.name === 'ValidationError') {
      const messages = Object.values(error.errors).map((err) => err.message);
      return res.status(400).json({ message: messages.join(', ') });
    }
    res.status(500).json({ message: error.message });
  }
};

// Update user profile by ID
const updateProfileById = async (req, res) => {
  try {
    const user = await User.findById(req.params.id);

    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    const allowedFields = [
      'name', 'phone', 'bio', 'gender', 'dateOfBirth', 'address', 'city', 'state', 'country', 'pincode',
      'parentName', 'parentPhone', 'schoolCollege', 'classStandard', 'stream'
    ];

    // Handle profile image upload
    if (req.files && req.files.profileImage) {
      const profileImage = req.files.profileImage;
      const allowedTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/gif'];
      const maxSize = 5 * 1024 * 1024; // 5MB

      if (!allowedTypes.includes(profileImage.mimetype)) {
        return res.status(400).json({ message: 'Invalid image type. Only JPEG, PNG, and GIF are allowed' });
      }

      if (profileImage.size > maxSize) {
        return res.status(400).json({ message: 'Image size too large. Maximum 5MB allowed' });
      }

      const fileName = `profile-${Date.now()}-${profileImage.name}`;
      const uploadPath = `uploads/profiles/${fileName}`;

      const fs = require('fs');
      const path = require('path');
      const dir = path.dirname(uploadPath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }

      await profileImage.mv(uploadPath);
      req.body.profileImage = `/uploads/profiles/${fileName}`;
      allowedFields.push('profileImage');
    }

    // Update only allowed fields
    allowedFields.forEach(field => {
      if (req.body[field] !== undefined) {
        user[field] = req.body[field];
      }
    });

    await user.save();

    res.json({ message: 'Profile updated successfully', user });
  } catch (error) {
    if (error.name === 'ValidationError') {
      const messages = Object.values(error.errors).map((err) => err.message);
      return res.status(400).json({ message: messages.join(', ') });
    }
    res.status(500).json({ message: error.message });
  }
};

const router = express.Router();

router.post('/register', register);
router.post('/login', login);
router.get('/profile', require('../middleware/authMiddleware'), getProfile);
router.get('/profile/:id', require('../middleware/authMiddleware'), getProfileById);
router.put('/profile', require('../middleware/authMiddleware'), updateProfile);
router.put('/profile/:id', require('../middleware/authMiddleware'), updateProfileById);

module.exports = router;