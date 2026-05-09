const mongoose = require('mongoose');

const notificationSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: [true, 'Notification must belong to a user']
  },
  title: {
    type: String,
    required: [true, 'Notification title is required'],
    maxlength: [200, 'Title cannot be more than 200 characters']
  },
  message: {
    type: String,
    required: [true, 'Notification message is required'],
    maxlength: [1000, 'Message cannot be more than 1000 characters']
  },
  type: {
    type: String,
    enum: [
      'course_enrollment',
      'course_completion',
      'live_class_reminder',
      'doubt_reply',
      'doubt_resolved',
      'announcement',
      'system',
      'custom'
    ],
    required: [true, 'Notification type is required']
  },
  priority: {
    type: String,
    enum: ['low', 'medium', 'high', 'urgent'],
    default: 'medium'
  },
  isRead: {
    type: Boolean,
    default: false
  },
  readAt: {
    type: Date,
    default: null
  },
  relatedId: {
    type: mongoose.Schema.Types.ObjectId,
    default: null,
    // Can reference different models based on type
    // course_enrollment -> Course
    // live_class_reminder -> LiveClass
    // doubt_reply/doubt_resolved -> Doubt
    // announcement -> Course
  },
  relatedModel: {
    type: String,
    enum: ['Course', 'LiveClass', 'Doubt', 'User'],
    default: null
  },
  actionUrl: {
    type: String,
    default: null
  },
  metadata: {
    type: mongoose.Schema.Types.Mixed,
    default: {}
  },
  expiresAt: {
    type: Date,
    default: null
  },
  sentVia: [{
    type: String,
    enum: ['in_app', 'email', 'sms', 'push'],
    default: ['in_app']
  }],
  emailSent: {
    type: Boolean,
    default: false
  },
  smsSent: {
    type: Boolean,
    default: false
  },
  pushSent: {
    type: Boolean,
    default: false
  }
}, {
  timestamps: true,
  toJSON: { virtuals: true },
  toObject: { virtuals: true }
});

// Index for better query performance
notificationSchema.index({ userId: 1 });
notificationSchema.index({ type: 1 });
notificationSchema.index({ isRead: 1 });
notificationSchema.index({ priority: 1 });
notificationSchema.index({ createdAt: -1 });
notificationSchema.index({ expiresAt: 1 });
notificationSchema.index({ userId: 1, isRead: 1, createdAt: -1 });

// Virtual for is expired
notificationSchema.virtual('isExpired').get(function() {
  return this.expiresAt && new Date() > this.expiresAt;
});

// Pre-save middleware to set expiration for certain types
notificationSchema.pre('save', function(next) {
  if (this.isNew && !this.expiresAt) {
    // Set default expiration based on type
    const expirationDays = {
      'live_class_reminder': 1, // 1 day
      'doubt_reply': 7, // 7 days
      'announcement': 7, // 7 days
      'course_enrollment': 365, // 1 year
      'course_completion': 365, // 1 year
      'system': 30, // 30 days
      'custom': 30 // 30 days
    };

    if (expirationDays[this.type]) {
      this.expiresAt = new Date();
      this.expiresAt.setDate(this.expiresAt.getDate() + expirationDays[this.type]);
    }
  }
  next();
});

// Instance method to mark as read
notificationSchema.methods.markAsRead = function() {
  if (!this.isRead) {
    this.isRead = true;
    this.readAt = new Date();
    return this.save();
  }
  return Promise.resolve(this);
};

// Instance method to mark as unread
notificationSchema.methods.markAsUnread = function() {
  if (this.isRead) {
    this.isRead = false;
    this.readAt = null;
    return this.save();
  }
  return Promise.resolve(this);
};

// Instance method to send via email
notificationSchema.methods.sendEmail = async function() {
  if (this.emailSent) return;

  try {
    // Email sending logic would go here
    // This is a placeholder for the actual email service integration
    console.log(`Sending email notification: ${this.title}`);

    this.emailSent = true;
    this.sentVia.push('email');
    return this.save();
  } catch (error) {
    console.error('Error sending email notification:', error);
    throw error;
  }
};

// Instance method to send via SMS
notificationSchema.methods.sendSMS = async function() {
  if (this.smsSent) return;

  try {
    // SMS sending logic would go here
    // This is a placeholder for the actual SMS service integration
    console.log(`Sending SMS notification: ${this.title}`);

    this.smsSent = true;
    this.sentVia.push('sms');
    return this.save();
  } catch (error) {
    console.error('Error sending SMS notification:', error);
    throw error;
  }
};

// Instance method to send push notification
notificationSchema.methods.sendPush = async function() {
  if (this.pushSent) return;

  try {
    // Push notification logic would go here
    // This is a placeholder for the actual push service integration
    console.log(`Sending push notification: ${this.title}`);

    this.pushSent = true;
    this.sentVia.push('push');
    return this.save();
  } catch (error) {
    console.error('Error sending push notification:', error);
    throw error;
  }
};

// Static method to create notification
notificationSchema.statics.createNotification = function(data) {
  const notification = new this(data);
  return notification.save();
};

// Static method to find user's notifications
notificationSchema.statics.findUserNotifications = function(userId, options = {}) {
  const { limit = 50, skip = 0, isRead = null, type = null } = options;

  const query = { userId };
  if (isRead !== null) query.isRead = isRead;
  if (type) query.type = type;

  return this.find(query)
    .sort({ createdAt: -1 })
    .limit(limit)
    .skip(skip);
};

// Static method to get unread count
notificationSchema.statics.getUnreadCount = function(userId) {
  return this.countDocuments({ userId, isRead: false });
};

// Static method to mark all as read
notificationSchema.statics.markAllAsRead = function(userId) {
  return this.updateMany(
    { userId, isRead: false },
    {
      isRead: true,
      readAt: new Date()
    }
  );
};

// Static method to clean expired notifications
notificationSchema.statics.cleanExpired = function() {
  return this.deleteMany({
    expiresAt: { $lt: new Date() }
  });
};

// Static method to create course enrollment notification
notificationSchema.statics.createEnrollmentNotification = function(userId, courseId, courseTitle) {
  return this.createNotification({
    userId,
    title: 'Course Enrollment Successful',
    message: `You have successfully enrolled in "${courseTitle}". Start learning now!`,
    type: 'course_enrollment',
    relatedId: courseId,
    relatedModel: 'Course',
    actionUrl: `/courses/${courseId}`,
    priority: 'medium'
  });
};

// Static method to create live class reminder
notificationSchema.statics.createLiveClassReminder = function(userId, liveClassId, classTitle, scheduledAt) {
  return this.createNotification({
    userId,
    title: 'Live Class Reminder',
    message: `Your live class "${classTitle}" is scheduled for ${scheduledAt.toLocaleString()}`,
    type: 'live_class_reminder',
    relatedId: liveClassId,
    relatedModel: 'LiveClass',
    actionUrl: `/live-classes/${liveClassId}`,
    priority: 'high'
  });
};

// Static method to create doubt reply notification
notificationSchema.statics.createDoubtReplyNotification = function(userId, doubtId, doubtTitle, replierName) {
  return this.createNotification({
    userId,
    title: 'New Reply to Your Doubt',
    message: `${replierName} replied to your doubt: "${doubtTitle}"`,
    type: 'doubt_reply',
    relatedId: doubtId,
    relatedModel: 'Doubt',
    actionUrl: `/doubts/${doubtId}`,
    priority: 'medium'
  });
};

module.exports = mongoose.model('Notification', notificationSchema);
