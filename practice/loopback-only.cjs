'use strict';
// For the four known local HTTP fixtures only. This is an assertion on Node's
// network calls, not an OS sandbox. Inherited by the fixtures' child CLIs.
const net = require('node:net');
const allowed = (host) => {
  if (host !== '127.0.0.1') throw Error('Local fixture accepts only 127.0.0.1');
};
const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  const opts = Array.isArray(args[0]) ? args[0][0] : args[0];
  allowed(typeof opts === 'object' ? opts.host : args[1]);
  return connect.apply(this,args);
};
const listen = net.Server.prototype.listen;
net.Server.prototype.listen = function (...args) {
  allowed(typeof args[0] === 'object' ? args[0].host : args[1]);
  return listen.apply(this,args);
};
require('node:dgram').createSocket = () => { throw Error('No UDP for local HTTP fixtures'); };
