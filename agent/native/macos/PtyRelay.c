// A pipe-to-PTY bridge for an owned Personal Commands terminal session.
// The child stays in this detached process group, so Stop and termination
// reach the whole managed command tree.
#include <errno.h>
#include <fcntl.h>
#include <poll.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/ioctl.h>
#include <sys/wait.h>
#include <time.h>
#include <unistd.h>
#include <util.h>

static volatile sig_atomic_t stopping = 0;
static void on_term(int signal_number) { (void)signal_number; stopping = 1; }

static long long milliseconds(void) {
    struct timespec time;
    if (clock_gettime(CLOCK_MONOTONIC, &time) != 0) return 0;
    return (long long)time.tv_sec * 1000 + time.tv_nsec / 1000000;
}

static int write_all(int fd, const char *bytes, size_t length) {
    while (length) {
        ssize_t written = write(fd, bytes, length);
        if (written > 0) { bytes += written; length -= (size_t)written; continue; }
        if (written < 0 && errno == EINTR) continue;
        return -1;
    }
    return 0;
}

static void stop_group(void) {
    // Entry requires a process group created for this exact relay.
    kill(-getpgrp(), SIGKILL);
    _exit(137);
}

int main(int argc, char **argv) {
    if (argc < 2 || argv[1][0] != '/' || getpid() != getpgrp()) return 2;
    const pid_t owner = getppid();
    signal(SIGPIPE, SIG_IGN);
    struct sigaction action;
    memset(&action, 0, sizeof(action));
    action.sa_handler = on_term;
    sigemptyset(&action.sa_mask);
    sigaction(SIGTERM, &action, NULL);
    sigaction(SIGHUP, &action, NULL);

    int master = -1, slave = -1;
    struct winsize size = {.ws_row = 24, .ws_col = 100};
    if (openpty(&master, &slave, NULL, NULL, &size) != 0) return 3;
    const pid_t child = fork();
    if (child < 0) { close(master); close(slave); return 4; }
    if (child == 0) {
        close(master);
        if (dup2(slave, STDIN_FILENO) < 0 || dup2(slave, STDOUT_FILENO) < 0 ||
            dup2(slave, STDERR_FILENO) < 0) _exit(126);
        if (slave > STDERR_FILENO) close(slave);
        signal(SIGTERM, SIG_DFL);
        signal(SIGHUP, SIG_DFL);
        signal(SIGPIPE, SIG_DFL);
        execv(argv[1], argv + 1);
        _exit(127);
    }
    close(slave);
    const int flags = fcntl(master, F_GETFL, 0);
    if (flags < 0 || fcntl(master, F_SETFL, flags | O_NONBLOCK) < 0) {
        kill(child, SIGKILL); close(master); waitpid(child, NULL, 0); return 5;
    }
    char input[4096], output[4096];
    size_t pending = 0, sent = 0;
    int stdin_open = 1, eof_queued = 0, master_open = 1;
    long long stop_at = 0;
    while (master_open) {
        if (getppid() != owner) stop_group();
        if (stopping) {
            if (!stop_at) { stop_at = milliseconds(); kill(child, SIGTERM); }
            if (milliseconds() - stop_at > 2000) stop_group();
        }
        struct pollfd fds[2] = {
            {.fd = stdin_open && pending == sent ? STDIN_FILENO : -1,
             .events = POLLIN},
            {.fd = master, .events = POLLIN | (pending > sent || eof_queued ? POLLOUT : 0)}
        };
        const int ready = poll(fds, 2, 250);
        if (ready < 0 && errno == EINTR) continue;
        if (ready < 0) { stopping = 1; continue; }
        if (fds[0].revents & (POLLIN | POLLHUP | POLLERR)) {
            const ssize_t count = read(STDIN_FILENO, input, sizeof(input));
            if (count > 0) { pending = (size_t)count; sent = 0; }
            else { stdin_open = 0; eof_queued = 1; }
        }
        if (fds[1].revents & POLLIN) {
            const ssize_t count = read(master, output, sizeof(output));
            if (count > 0) {
                if (write_all(STDOUT_FILENO, output, (size_t)count) < 0) stop_group();
            } else if (count == 0 || errno != EAGAIN) master_open = 0;
        }
        if (fds[1].revents & POLLOUT) {
            if (pending > sent) {
                const ssize_t count = write(master, input + sent, pending - sent);
                if (count > 0) sent += (size_t)count;
                else if (count < 0 && errno != EAGAIN && errno != EINTR) master_open = 0;
            } else if (eof_queued) {
                const char eof = 4; // Terminal VEOF, not an invented answer.
                const ssize_t count = write(master, &eof, 1);
                if (count == 1) eof_queued = 0;
                else if (count < 0 && errno != EAGAIN && errno != EINTR) master_open = 0;
            }
        }
        if (fds[1].revents & (POLLHUP | POLLERR | POLLNVAL)) {
            const ssize_t count = read(master, output, sizeof(output));
            if (count > 0) {
                if (write_all(STDOUT_FILENO, output, (size_t)count) < 0) stop_group();
            } else if (count == 0 || errno != EAGAIN) master_open = 0;
        }
    }
    close(master);
    int status = 0;
    for (;;) {
        const pid_t reaped = waitpid(child, &status, WNOHANG);
        if (reaped == child) break;
        if (reaped < 0 && errno != EINTR) return 6;
        if (getppid() != owner) stop_group();
        if (stopping && !stop_at) { stop_at = milliseconds(); kill(child, SIGTERM); }
        if (stopping && stop_at && milliseconds() - stop_at > 2000) stop_group();
        struct timespec pause = {.tv_sec = 0, .tv_nsec = 100000000};
        nanosleep(&pause, NULL);
    }
    if (WIFEXITED(status)) return WEXITSTATUS(status);
    return WIFSIGNALED(status) ? 128 + WTERMSIG(status) : 1;
}
