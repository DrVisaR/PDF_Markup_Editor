const { run } = require('./lib'); require('./t_new'); require('./t_core');
run(process.argv[2]).then(f => process.exit(f ? 1 : 0));
