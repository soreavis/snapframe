// Preload for a child process (node -r): outside.localhost passes for a public host,
// and a connection to it ends on loopback.
const dns = require("dns");
const net = require("net");
const { promisify } = require("util");

const OUTSIDE = "outside.localhost";
const lookup = promisify(dns.lookup);
const { connect } = net;

dns.lookup[promisify.custom] = async (hostname, options) =>
  hostname === OUTSIDE ? [{ address: "203.0.113.10", family: 4 }] : lookup(hostname, options);
net.connect = (options, ...rest) =>
  connect(options.host === OUTSIDE ? { host: "127.0.0.1", port: options.port } : options, ...rest);
