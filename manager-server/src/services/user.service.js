'use strict';

const crypto = require('node:crypto');
const { HttpError } = require('../utils/httpError');

const USERNAME_REGEX = /^[a-zA-Z0-9._-]{3,32}$/;

function hashScryptPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

class UserService {
  constructor({ config, repos, logger }) {
    this.config = config;
    this.repos = repos;
    this.logger = logger;
  }

  getCapacitySummary() {
    const totalUsers = this.repos.countUsers();
    return {
      totalUsers,
      maxUsers: this.config.maxUsers,
      availableSlots: Math.max(0, this.config.maxUsers - totalUsers),
    };
  }

  listUsers() {
    return {
      ...this.getCapacitySummary(),
      users: this.repos.listUsers(),
    };
  }

  createUser({ username, password, role = 'user' }, actor = 'admin') {
    const normalizedUsername = String(username || '').trim();
    if (!USERNAME_REGEX.test(normalizedUsername)) {
      throw new HttpError(
        400,
        'username must be 3-32 characters (letters, numbers, dot, underscore, hyphen)',
        'INVALID_INPUT'
      );
    }

    if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
      throw new HttpError(
        400,
        'password must be between 8 and 128 characters',
        'INVALID_INPUT'
      );
    }

    const normalizedRole = role === 'admin' ? 'admin' : role === 'user' ? 'user' : null;
    if (!normalizedRole) {
      throw new HttpError(400, "role must be 'admin' or 'user'", 'INVALID_INPUT');
    }

    if (normalizedRole === 'admin' && this.repos.countAdmins() >= 1) {
      throw new HttpError(
        409,
        'Only one administrator account is permitted (plus up to four normal users).',
        'ADMIN_LIMIT_REACHED'
      );
    }

    const totalUsers = this.repos.countUsers();
    if (totalUsers >= this.config.maxUsers) {
      throw new HttpError(
        409,
        `Maximum user limit reached (${this.config.maxUsers} total users including administrator).`,
        'USER_LIMIT_REACHED',
        { totalUsers, maxUsers: this.config.maxUsers }
      );
    }

    if (this.repos.getAccountByUsername(normalizedUsername)) {
      throw new HttpError(409, `Username '${normalizedUsername}' already exists`, 'USERNAME_EXISTS');
    }

    const passwordHash = hashScryptPassword(password);
    const created = this.repos.createUserAccount({
      username: normalizedUsername,
      passwordHash,
      role: normalizedRole,
    });

    this.repos.recordAudit('user.created', actor, {
      userId: created.id,
      username: created.username,
      role: created.role,
    });
    this.logger.info('User account created', {
      userId: created.id,
      username: created.username,
      role: created.role,
      totalUsers: totalUsers + 1,
      maxUsers: this.config.maxUsers,
    });

    return created;
  }

  deleteUser(targetUserId, requestingUser) {
    const id = Number.parseInt(String(targetUserId), 10);
    if (Number.isNaN(id) || id < 1) {
      throw new HttpError(400, 'Invalid user id', 'INVALID_INPUT');
    }

    const target = this.repos.getAccountById(id);
    if (!target) {
      throw new HttpError(404, `User ${id} not found`, 'USER_NOT_FOUND');
    }

    if (requestingUser && requestingUser.uid === id) {
      throw new HttpError(400, 'Cannot delete your own active account', 'CANNOT_DELETE_SELF');
    }

    if (target.role === 'admin' && this.repos.countAdmins() <= 1) {
      throw new HttpError(409, 'Cannot delete the last remaining administrator', 'LAST_ADMIN');
    }

    const runningOwned = this.repos.countInstances({ ownerId: id, status: 'running' });
    if (runningOwned > 0) {
      throw new HttpError(
        409,
        'Stop all running bot instances owned by this user before revoking their account',
        'INSTANCE_RUNNING'
      );
    }

    this.repos.revokeSessionsForAccount(id);
    this.repos.deleteUserById(id);
    this.repos.recordAudit('user.deleted', requestingUser?.username || 'admin', {
      userId: id,
      username: target.username,
    });
    this.logger.info('User account revoked', { userId: id, username: target.username });

    return { deleted: true, userId: id, username: target.username };
  }
}

module.exports = { UserService, hashScryptPassword };
