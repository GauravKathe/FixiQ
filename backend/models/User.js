const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const userSchema = new mongoose.Schema({
    name: {
        type: String,
        required: true,
        trim: true
    },
    email: {
        type: String,
        required: true,
        unique: true,
        trim: true,
        lowercase: true
    },
    firebaseUid: {
        type: String,
        unique: true,
        sparse: true
    },
    password: {
        type: String,
        required: false
    },
    role: {
        type: String,
        enum: ['user', 'admin'],
        default: 'user'
    },
    level: {
        type: Number,
        default: 1
    },
    avatar: {
        type: String,
        default: ''
    },
    systemContext: {
        distro: String,
        packageManagers: [String],
        shell: String,
        terminal: String,
        arch: String,
        cpuArchitecture: String,
        hostname: String,
        installedTools: [String],
        installedRuntimes: [String],
        userAgent: String,
        runtimes: {
            python: String,
            node: String,
            java: String,
            docker: String,
            go: String,
            ruby: String,
            php: String
        },
        wslDetected: Boolean,
        dockerAvailable: Boolean,
        homeDir: String,
        os: String,
        platform: String
    },
    createdAt: {
        type: Date,
        default: Date.now
    }
});

// Hash password before saving
userSchema.pre('save', async function (next) {
    if (!this.isModified('password')) return next();

    try {
        const salt = await bcrypt.genSalt(10);
        this.password = await bcrypt.hash(this.password, salt);
        next();
    } catch (err) {
        next(err);
    }
});

// Method to compare password
userSchema.methods.comparePassword = async function (candidatePassword) {
    return bcrypt.compare(candidatePassword, this.password);
};

module.exports = mongoose.model('User', userSchema);
