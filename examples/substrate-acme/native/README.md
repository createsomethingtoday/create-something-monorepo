# Blood order check

Optional second implementation for developers with Blood 0.0.30. Build before the first run from this directory.

```sh
blood check
blood test
blood lint
blood build -o acme-check
cd ..
./acme run
```

The workday runs the locally built executable against a copy of orders.json. Its output must agree with the default check before a draft can be written. The standalone checker accepts unsigned 64-bit cents. The workshop limits cents to the exact integer range of the system JSON tool. Replaying unchanged data reuses an existing checked run. Test a new build in a fresh workshop.
