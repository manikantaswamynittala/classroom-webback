const mongoose = require('mongoose');

const scheduleSchema = new mongoose.Schema({
  courseId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Course',
    required: [true, 'Schedule must belong to a course']
  },
  title: {
    type: String,
    required: [true, 'Schedule title is required'],
    trim: true,
    maxlength: [100, 'Title cannot be more than 100 characters']
  },
  description: {
    type: String,
    maxlength: [500, 'Description cannot be more than 500 characters'],
    default: ''
  },
  type: {
    type: String,
    enum: ['lesson', 'live_class', 'milestone', 'custom'],
    required: [true, 'Schedule type is required']
  },
  relatedId: {
    type: mongoose.Schema.Types.ObjectId,
    default: null,
    // References different models based on type:
    // lesson -> Lesson
    // live_class -> LiveClass
  },
  startDate: {
    type: Date,
    required: [true, 'Start date is required']
  },
  endDate: {
    type: Date,
    default: null
  },
  duration: {
    type: Number, // in minutes
    default: null,
    min: [15, 'Duration must be at least 15 minutes']
  },
  isAllDay: {
    type: Boolean,
    default: false
  },
  recurrence: {
    type: {
      type: String,
      enum: ['none', 'daily', 'weekly', 'monthly'],
      default: 'none'
    },
    interval: {
      type: Number,
      default: 1,
      min: [1, 'Interval must be at least 1']
    },
    endDate: {
      type: Date,
      default: null
    },
    daysOfWeek: [{
      type: Number,
      min: [0, 'Day must be between 0-6'],
      max: [6, 'Day must be between 0-6']
    }] // 0 = Sunday, 1 = Monday, etc.
  },
  priority: {
    type: String,
    enum: ['low', 'medium', 'high', 'urgent'],
    default: 'medium'
  },
  status: {
    type: String,
    enum: ['scheduled', 'in_progress', 'completed', 'cancelled', 'postponed'],
    default: 'scheduled'
  },
  assignedTo: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  }],
  tags: [{
    type: String,
    trim: true,
    maxlength: [50, 'Tag cannot be more than 50 characters']
  }],
  color: {
    type: String,
    default: '#3B82F6', // Default blue color
    validate: {
      validator: function(v) {
        return /^#[0-9A-F]{6}$/i.test(v);
      },
      message: 'Color must be a valid hex color code'
    }
  },
  location: {
    type: String,
    maxlength: [200, 'Location cannot be more than 200 characters'],
    default: ''
  },
  virtualLink: {
    type: String,
    default: null
  },
  attachments: [{
    filename: {
      type: String,
      required: true
    },
    url: {
      type: String,
      required: true
    },
    fileType: {
      type: String,
      enum: ['document', 'image', 'video', 'link'],
      required: true
    },
    uploadedAt: {
      type: Date,
      default: Date.now
    }
  }],
  reminders: [{
    type: {
      type: String,
      enum: ['email', 'notification', 'sms'],
      required: true
    },
    minutesBefore: {
      type: Number,
      required: true,
      min: [0, 'Reminder time cannot be negative']
    },
    sent: {
      type: Boolean,
      default: false
    },
    sentAt: {
      type: Date,
      default: null
    }
  }],
  progress: {
    type: Number,
    default: 0,
    min: [0, 'Progress cannot be negative'],
    max: [100, 'Progress cannot exceed 100']
  },
  completedAt: {
    type: Date,
    default: null
  },
  notes: {
    type: String,
    maxlength: [1000, 'Notes cannot be more than 1000 characters'],
    default: ''
  },
  isPublic: {
    type: Boolean,
    default: true
  },
  createdBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: [true, 'Schedule must have a creator']
  }
}, {
  timestamps: true,
  toJSON: { virtuals: true },
  toObject: { virtuals: true }
});

// Index for better query performance
scheduleSchema.index({ courseId: 1 });
scheduleSchema.index({ type: 1 });
scheduleSchema.index({ startDate: 1 });
scheduleSchema.index({ endDate: 1 });
scheduleSchema.index({ status: 1 });
scheduleSchema.index({ assignedTo: 1 });
scheduleSchema.index({ createdBy: 1 });
scheduleSchema.index({ 'recurrence.type': 1 });
scheduleSchema.index({ startDate: 1, endDate: 1 });

// Virtual for is overdue
scheduleSchema.virtual('isOverdue').get(function() {
  return this.status !== 'completed' && this.endDate && new Date() > this.endDate;
});

// Virtual for is upcoming
scheduleSchema.virtual('isUpcoming').get(function() {
  const now = new Date();
  const oneHourFromNow = new Date(now.getTime() + 60 * 60 * 1000);
  return this.startDate > now && this.startDate <= oneHourFromNow;
});

// Virtual for duration in hours
scheduleSchema.virtual('durationHours').get(function() {
  return this.duration ? Math.round((this.duration / 60) * 100) / 100 : null;
});

// Pre-save validation
scheduleSchema.pre('save', function(next) {
  if (this.endDate && this.startDate > this.endDate) {
    return next(new Error('End date must be after start date'));
  }

  if (this.recurrence.type !== 'none' && !this.recurrence.endDate) {
    // Set default recurrence end date (6 months from start)
    this.recurrence.endDate = new Date(this.startDate);
    this.recurrence.endDate.setMonth(this.recurrence.endDate.getMonth() + 6);
  }

  next();
});

// Instance method to mark as completed
scheduleSchema.methods.markCompleted = function() {
  this.status = 'completed';
  this.progress = 100;
  this.completedAt = new Date();
  return this.save();
};

// Instance method to update progress
scheduleSchema.methods.updateProgress = function(progress) {
  this.progress = Math.min(100, Math.max(0, progress));
  if (this.progress === 100 && this.status !== 'completed') {
    this.status = 'completed';
    this.completedAt = new Date();
  }
  return this.save();
};

// Instance method to postpone
scheduleSchema.methods.postpone = function(newStartDate, newEndDate = null) {
  this.startDate = newStartDate;
  if (newEndDate) this.endDate = newEndDate;
  this.status = 'scheduled';
  return this.save();
};

// Instance method to cancel
scheduleSchema.methods.cancel = function() {
  this.status = 'cancelled';
  return this.save();
};

// Instance method to add reminder
scheduleSchema.methods.addReminder = function(type, minutesBefore) {
  const existingReminder = this.reminders.find(r =>
    r.type === type && r.minutesBefore === minutesBefore
  );

  if (!existingReminder) {
    this.reminders.push({
      type,
      minutesBefore,
      sent: false
    });
  }

  return this.save();
};

// Instance method to check and send reminders
scheduleSchema.methods.checkAndSendReminders = async function() {
  const now = new Date();

  for (const reminder of this.reminders) {
    if (reminder.sent) continue;

    const reminderTime = new Date(this.startDate.getTime() - reminder.minutesBefore * 60 * 1000);

    if (now >= reminderTime) {
      try {
        // Send reminder based on type
        if (reminder.type === 'email') {
          await this.sendEmailReminder();
        } else if (reminder.type === 'notification') {
          await this.sendNotificationReminder();
        } else if (reminder.type === 'sms') {
          await this.sendSMSReminder();
        }

        reminder.sent = true;
        reminder.sentAt = new Date();
      } catch (error) {
        console.error(`Error sending ${reminder.type} reminder:`, error);
      }
    }
  }

  return this.save();
};

// Placeholder methods for sending reminders (to be implemented with actual services)
scheduleSchema.methods.sendEmailReminder = async function() {
  console.log(`Sending email reminder for schedule: ${this.title}`);
  // Implement email sending logic
};

scheduleSchema.methods.sendNotificationReminder = async function() {
  console.log(`Sending notification reminder for schedule: ${this.title}`);
  // Implement notification sending logic
};

scheduleSchema.methods.sendSMSReminder = async function() {
  console.log(`Sending SMS reminder for schedule: ${this.title}`);
  // Implement SMS sending logic
};

// Static method to find schedules by course
scheduleSchema.statics.findByCourse = function(courseId, options = {}) {
  const { startDate, endDate, status, type } = options;

  const query = { courseId };

  if (startDate || endDate) {
    query.startDate = {};
    if (startDate) query.startDate.$gte = startDate;
    if (endDate) query.startDate.$lte = endDate;
  }

  if (status) query.status = status;
  if (type) query.type = type;

  return this.find(query)
    .populate('createdBy', 'name email')
    .populate('assignedTo', 'name email')
    .sort({ startDate: 1 });
};

// Static method to find upcoming schedules
scheduleSchema.statics.findUpcoming = function(courseId, limit = 10) {
  return this.find({
    courseId,
    startDate: { $gte: new Date() },
    status: { $in: ['scheduled', 'in_progress'] }
  })
  .populate('createdBy', 'name email')
  .populate('assignedTo', 'name email')
  .sort({ startDate: 1 })
  .limit(limit);
};

// Static method to find overdue schedules
scheduleSchema.statics.findOverdue = function(courseId) {
  return this.find({
    courseId,
    endDate: { $lt: new Date() },
    status: { $nin: ['completed', 'cancelled'] }
  })
  .populate('createdBy', 'name email')
  .populate('assignedTo', 'name email')
  .sort({ endDate: -1 });
};

// Static method to find schedules for user
scheduleSchema.statics.findForUser = function(userId, options = {}) {
  const { startDate, endDate, status, courseId } = options;

  const query = {
    $or: [
      { assignedTo: userId },
      { createdBy: userId }
    ]
  };

  if (courseId) query.courseId = courseId;

  if (startDate || endDate) {
    query.startDate = {};
    if (startDate) query.startDate.$gte = startDate;
    if (endDate) query.startDate.$lte = endDate;
  }

  if (status) query.status = status;

  return this.find(query)
    .populate('courseId', 'title')
    .populate('createdBy', 'name email')
    .populate('assignedTo', 'name email')
    .sort({ startDate: 1 });
};

// Static method to get course progress
scheduleSchema.statics.getCourseProgress = function(courseId) {
  return this.aggregate([
    { $match: { courseId: mongoose.Types.ObjectId(courseId) } },
    {
      $group: {
        _id: null,
        totalSchedules: { $sum: 1 },
        completedSchedules: {
          $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] }
        },
        totalProgress: { $sum: '$progress' }
      }
    },
    {
      $project: {
        totalSchedules: 1,
        completedSchedules: 1,
        averageProgress: {
          $cond: [
            { $eq: ['$totalSchedules', 0] },
            0,
            { $divide: ['$totalProgress', '$totalSchedules'] }
          ]
        },
        completionRate: {
          $cond: [
            { $eq: ['$totalSchedules', 0] },
            0,
            { $multiply: [{ $divide: ['$completedSchedules', '$totalSchedules'] }, 100] }
          ]
        }
      }
    }
  ]);
};

module.exports = mongoose.model('Schedule', scheduleSchema);
