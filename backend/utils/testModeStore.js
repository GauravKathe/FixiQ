const bcrypt = require('bcryptjs');

const state = {
  users: [],
  scripts: [],
};

const isTestMode = () => process.env.UNIFIX_TEST_MODE === 'true';

const createId = (prefix) => `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;

const sanitizeUser = (user) => ({
  _id: user._id,
  id: user._id,
  name: user.name,
  email: user.email,
  role: user.role,
  level: user.level,
  avatar: user.avatar,
  systemContext: user.systemContext || {},
});

async function createUser({ name, email, password, role, systemContext }) {
  const normalizedEmail = String(email).trim().toLowerCase();
  const hashedPassword = await bcrypt.hash(password, 10);
  const user = {
    _id: createId('user'),
    name,
    email: normalizedEmail,
    password: hashedPassword,
    role: role || 'user',
    level: role === 'admin' ? 4 : 1,
    avatar: '',
    systemContext: systemContext || {},
  };

  state.users.push(user);
  return sanitizeUser(user);
}

function findUserByEmail(email) {
  const normalizedEmail = String(email).trim().toLowerCase();
  const user = state.users.find((entry) => entry.email === normalizedEmail);
  return user || null;
}

function findUserById(id) {
  const user = state.users.find((entry) => entry._id === id);
  return user || null;
}

async function comparePassword(user, candidatePassword) {
  return bcrypt.compare(candidatePassword, user.password);
}

function updateUserSystemContext(id, systemContext) {
  const user = findUserById(id);
  if (!user) return null;
  user.systemContext = systemContext;
  return sanitizeUser(user);
}

function createScript(doc) {
  const script = {
    _id: createId('script'),
    ...doc,
  };
  state.scripts.push(script);
  return script;
}

module.exports = {
  isTestMode,
  createUser,
  findUserByEmail,
  findUserById,
  comparePassword,
  updateUserSystemContext,
  createScript,
  sanitizeUser,
};
