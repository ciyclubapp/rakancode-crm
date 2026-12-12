# 0003 Master Admin access to brands

Date: 12 Dec 2026

The platform owner (Master Admin) can open any brand for support. Each visit needs a reason and is logged in `platform_access_log` before anything is read. The log is invisible to brands, cannot be changed or deleted, and visits are read-only unless write mode is chosen (write mode also writes the brand's normal audit log). The terms of service tell customers that support access exists and is logged.
