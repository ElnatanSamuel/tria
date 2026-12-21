#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <linux/landlock.h>
#include <stdio.h>
#include <stdlib.h>
#include <sys/prctl.h>
#include <sys/syscall.h>
#include <unistd.h>

#ifndef LANDLOCK_ACCESS_FS_TRUNCATE
#define LANDLOCK_ACCESS_FS_TRUNCATE (1ULL << 14)
#endif
#ifndef LANDLOCK_ACCESS_FS_REFER
#define LANDLOCK_ACCESS_FS_REFER (1ULL << 13)
#endif

static void fail(const char *reason) {
    perror(reason);
    exit(125);
}

static void allow(int fd, const char *path, unsigned long long rights) {
    int dir = open(path, O_PATH | O_CLOEXEC | O_NOFOLLOW);
    if (dir < 0) fail("Landlock scratch directory");
    struct landlock_path_beneath_attr rule = {.allowed_access=rights, .parent_fd=dir};
    if (syscall(SYS_landlock_add_rule, fd, LANDLOCK_RULE_PATH_BENEATH, &rule, 0))
        fail("Landlock path rule");
    close(dir);
}

int main(int argc, char **argv) {
    if (argc < 3) return 125;
    long abi = syscall(SYS_landlock_create_ruleset, NULL, 0, LANDLOCK_CREATE_RULESET_VERSION);
    if (abi < 3) {
        fputs("Read-only launch requires enabled Landlock ABI 3 or newer.\n", stderr);
        return 125;
    }
    const unsigned long long writes = LANDLOCK_ACCESS_FS_WRITE_FILE |
        LANDLOCK_ACCESS_FS_REMOVE_DIR | LANDLOCK_ACCESS_FS_REMOVE_FILE |
        LANDLOCK_ACCESS_FS_MAKE_CHAR | LANDLOCK_ACCESS_FS_MAKE_DIR |
        LANDLOCK_ACCESS_FS_MAKE_REG | LANDLOCK_ACCESS_FS_MAKE_SOCK |
        LANDLOCK_ACCESS_FS_MAKE_FIFO | LANDLOCK_ACCESS_FS_MAKE_BLOCK |
        LANDLOCK_ACCESS_FS_MAKE_SYM | LANDLOCK_ACCESS_FS_REFER | LANDLOCK_ACCESS_FS_TRUNCATE;
    struct landlock_ruleset_attr rules = {.handled_access_fs=writes};
    int fd = syscall(SYS_landlock_create_ruleset, &rules, sizeof(rules), 0);
    if (fd < 0) fail("Landlock ruleset");
    allow(fd, argv[1], writes);
    allow(fd, "/dev/null", LANDLOCK_ACCESS_FS_WRITE_FILE | LANDLOCK_ACCESS_FS_TRUNCATE);
    if (prctl(PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0)) fail("Landlock no_new_privs");
    if (syscall(SYS_landlock_restrict_self, fd, 0)) fail("Landlock enforcement");
    close(fd);
    execv(argv[2], &argv[2]);
    fail("Restricted CLI launch");
}
