const fs = require('fs');

function isBanned(userId) {
    try {
        const { resolveDataPath } = require('./instancePaths');
        const bannedUsers = JSON.parse(fs.readFileSync(resolveDataPath('banned.json'), 'utf8'));
        return bannedUsers.includes(userId);
    } catch (error) {
        console.error('Error checking banned status:', error);
        return false;
    }
}

module.exports = { isBanned }; 