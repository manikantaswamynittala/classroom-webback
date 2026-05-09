const mongoose = require('mongoose');

const analyticsSchema = new mongoose.Schema({
  courseId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Course',
    required: [true, 'Analytics must belong to a course']
  },
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null // null for course-level analytics
  },
  type: {
    type: String,
    enum: [
      'course_overview',
      'user_progress',
      'engagement',
      'completion_rates',
      'time_spent',
      'doubt_resolution',
      'live_class_attendance',
      'custom'
    ],
    required: [true, 'Analytics type is required']
  },
  period: {
    type: String,
    enum: ['daily', 'weekly', 'monthly', 'quarterly', 'yearly', 'custom'],
    default: 'monthly'
  },
  startDate: {
    type: Date,
    required: [true, 'Start date is required']
  },
  endDate: {
    type: Date,
    required: [true, 'End date is required']
  },
  data: {
    type: mongoose.Schema.Types.Mixed,
    required: [true, 'Analytics data is required']
  },
  metrics: {
    // Common metrics that can be calculated
    totalStudents: {
      type: Number,
      default: 0
    },
    activeStudents: {
      type: Number,
      default: 0
    },
    completionRate: {
      type: Number,
      default: 0,
      min: 0,
      max: 100
    },
    averageScore: {
      type: Number,
      default: 0,
      min: 0,
      max: 100
    },
    totalTimeSpent: {
      type: Number, // in minutes
      default: 0
    },
    averageTimeSpent: {
      type: Number, // in minutes
      default: 0
    },
    totalDoubts: {
      type: Number,
      default: 0
    },
    resolvedDoubts: {
      type: Number,
      default: 0
    },
    doubtResolutionRate: {
      type: Number,
      default: 0,
      min: 0,
      max: 100
    },
    liveClassAttendance: {
      type: Number,
      default: 0,
      min: 0,
      max: 100
    },
    engagementScore: {
      type: Number,
      default: 0,
      min: 0,
      max: 100
    }
  },
  trends: {
    // Trend data for comparison
    previousPeriod: {
      type: mongoose.Schema.Types.Mixed,
      default: {}
    },
    change: {
      type: mongoose.Schema.Types.Mixed,
      default: {}
    },
    trend: {
      type: String,
      enum: ['increasing', 'decreasing', 'stable'],
      default: 'stable'
    }
  },
  generatedAt: {
    type: Date,
    default: Date.now
  },
  isActive: {
    type: Boolean,
    default: true
  }
}, {
  timestamps: true,
  toJSON: { virtuals: true },
  toObject: { virtuals: true }
});

// Index for better query performance
analyticsSchema.index({ courseId: 1 });
analyticsSchema.index({ userId: 1 });
analyticsSchema.index({ type: 1 });
analyticsSchema.index({ period: 1 });
analyticsSchema.index({ startDate: 1, endDate: 1 });
analyticsSchema.index({ generatedAt: -1 });

// Virtual for duration in days
analyticsSchema.virtual('durationDays').get(function() {
  return Math.ceil((this.endDate - this.startDate) / (1000 * 60 * 60 * 24));
});

// Pre-save validation
analyticsSchema.pre('save', function(next) {
  if (this.startDate >= this.endDate) {
    return next(new Error('End date must be after start date'));
  }
  next();
});

// Instance method to update metrics
analyticsSchema.methods.updateMetrics = function(newMetrics) {
  Object.assign(this.metrics, newMetrics);
  this.generatedAt = new Date();
  return this.save();
};

// Instance method to calculate trends
analyticsSchema.methods.calculateTrends = function(previousAnalytics) {
  if (!previousAnalytics) return this;

  const current = this.metrics;
  const previous = previousAnalytics.metrics;

  this.trends.previousPeriod = previous;

  // Calculate changes for key metrics
  const metricsToCompare = [
    'totalStudents', 'activeStudents', 'completionRate',
    'averageScore', 'totalTimeSpent', 'averageTimeSpent',
    'totalDoubts', 'resolvedDoubts', 'doubtResolutionRate',
    'liveClassAttendance', 'engagementScore'
  ];

  metricsToCompare.forEach(metric => {
    if (current[metric] !== undefined && previous[metric] !== undefined) {
      const change = current[metric] - previous[metric];
      const changePercent = previous[metric] !== 0 ?
        (change / previous[metric]) * 100 : 0;

      this.trends.change[metric] = {
        absolute: change,
        percentage: Math.round(changePercent * 100) / 100
      };
    }
  });

  // Determine overall trend
  const positiveChanges = Object.values(this.trends.change)
    .filter(change => change.percentage > 5).length;
  const negativeChanges = Object.values(this.trends.change)
    .filter(change => change.percentage < -5).length;

  if (positiveChanges > negativeChanges) {
    this.trends.trend = 'increasing';
  } else if (negativeChanges > positiveChanges) {
    this.trends.trend = 'decreasing';
  } else {
    this.trends.trend = 'stable';
  }

  return this.save();
};

// Static method to find analytics by course
analyticsSchema.statics.findByCourse = function(courseId, type = null, period = null) {
  const query = { courseId, isActive: true };
  if (type) query.type = type;
  if (period) query.period = period;

  return this.find(query).sort({ generatedAt: -1 });
};

// Static method to find user analytics
analyticsSchema.statics.findByUser = function(userId, courseId = null, type = null) {
  const query = { userId, isActive: true };
  if (courseId) query.courseId = courseId;
  if (type) query.type = type;

  return this.find(query).sort({ generatedAt: -1 });
};

// Static method to get latest analytics
analyticsSchema.statics.getLatest = function(courseId, type) {
  return this.findOne({ courseId, type, isActive: true })
    .sort({ generatedAt: -1 });
};

// Static method to generate course overview analytics
analyticsSchema.statics.generateCourseOverview = async function(courseId, startDate, endDate) {
  try {
    const Course = mongoose.model('Course');
    const User = mongoose.model('User');
    const Doubt = mongoose.model('Doubt');
    const LiveClass = mongoose.model('LiveClass');

    // Get course info
    const course = await Course.findById(courseId);
    if (!course) throw new Error('Course not found');

    // Calculate metrics
    const enrolledStudents = course.enrolledStudents.length;
    const completedStudents = course.completedBy.length;

    // Doubt resolution
    const doubts = await Doubt.find({
      courseId,
      createdAt: { $gte: startDate, $lte: endDate }
    });

    const resolvedDoubts = doubts.filter(doubt => doubt.status === 'resolved').length;
    const doubtResolutionRate = doubts.length > 0 ? (resolvedDoubts / doubts.length) * 100 : 0;

    // Live class attendance (simplified)
    const liveClasses = await LiveClass.find({
      courseId,
      scheduledAt: { $gte: startDate, $lte: endDate }
    });

    let totalAttendance = 0;
    let totalPossibleAttendance = 0;

    for (const liveClass of liveClasses) {
      totalPossibleAttendance += enrolledStudents;
      totalAttendance += liveClass.attendees.length;
    }

    const liveClassAttendance = totalPossibleAttendance > 0 ?
      (totalAttendance / totalPossibleAttendance) * 100 : 0;

    // Create analytics record
    const analytics = new this({
      courseId,
      type: 'course_overview',
      period: 'monthly',
      startDate,
      endDate,
      data: {
        enrolledStudents,
        completedStudents,
        doubtsCount: doubts.length,
        liveClassesCount: liveClasses.length
      },
      metrics: {
        totalStudents: enrolledStudents,
        activeStudents: enrolledStudents, // Simplified
        completionRate: enrolledStudents > 0 ? (completedStudents / enrolledStudents) * 100 : 0,
        totalDoubts: doubts.length,
        resolvedDoubts,
        doubtResolutionRate,
        liveClassAttendance
      }
    });

    return analytics.save();
  } catch (error) {
    throw error;
  }
};

// Static method to generate user progress analytics
analyticsSchema.statics.generateUserProgress = async function(userId, courseId, startDate, endDate) {
  try {
    const User = mongoose.model('User');
    const Lesson = mongoose.model('Lesson');
    const Doubt = mongoose.model('Doubt');

    // Get user course progress
    const user = await User.findById(userId);
    if (!user) throw new Error('User not found');

    const courseProgress = user.courseProgress.find(cp => cp.course.toString() === courseId.toString());
    if (!courseProgress) throw new Error('User not enrolled in course');

    // Doubts asked
    const doubts = await Doubt.find({
      userId,
      courseId,
      createdAt: { $gte: startDate, $lte: endDate }
    });

    // Lesson completion
    const completedLessons = courseProgress.completedLessons.length;
    const totalLessons = await Lesson.countDocuments({
      topicId: { $in: courseProgress.completedTopics }
    });

    const completionRate = totalLessons > 0 ? (completedLessons / totalLessons) * 100 : 0;

    // Create analytics record
    const analytics = new this({
      courseId,
      userId,
      type: 'user_progress',
      period: 'monthly',
      startDate,
      endDate,
      data: {
        completedLessons,
        totalLessons,
        doubtsCount: doubts.length,
        currentProgress: courseProgress.progress
      },
      metrics: {
        completionRate,
        totalDoubts: doubts.length,
        engagementScore: completionRate
      }
    });

    return analytics.save();
  } catch (error) {
    throw error;
  }
};

// Static method to clean old analytics
analyticsSchema.statics.cleanOldAnalytics = function(daysToKeep = 365) {
  const cutoffDate = new Date();
  cutoffDate.setDate(cutoffDate.getDate() - daysToKeep);

  return this.updateMany(
    { generatedAt: { $lt: cutoffDate } },
    { isActive: false }
  );
};

module.exports = mongoose.model('Analytics', analyticsSchema);
