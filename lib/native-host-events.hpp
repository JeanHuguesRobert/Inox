// 2026-12-13 — Inox #33/#42. Experimental Linux/POSIX host event adapter.
// One owner thread, no callbacks into the VM, no scheduler, no new dependency.
// The caller owns its original fd and must cancel before closing it. The
// adapter owns a CLOEXEC duplicate so poll cannot observe a reused fd number.
#pragma once
#include <poll.h>
#include <fcntl.h>
#include <unistd.h>
#include <time.h>
#include <cerrno>
#include <cstdint>
#include <climits>
#include <cstddef>

namespace inox_native {
template<std::size_t Capacity = 64>
class HostEvents {
    static_assert(Capacity > 0);
public:
    using Id = std::int32_t;
    enum class Kind { timer, readiness };
    enum class Step { delivered, empty, error };
    struct Event {
        Id id = 0;
        Kind kind = Kind::timer;
        short flags = 0; // raw poll revents, including HUP/ERR
        bool failed = false; // POLLNVAL indicates an invalid watched handle
    };

    HostEvents() = default;
    HostEvents(const HostEvents&) = delete;
    HostEvents& operator=(const HostEvents&) = delete;
    ~HostEvents() { close(); }

    Id watch(int fd, short interests, Id owner = 0) {
        if (fd < 0 || !interests || (interests & ~(POLLIN|POLLOUT|POLLPRI))) {
            errno = EINVAL; return 0;
        }
        Slot* s = allocate();
        if (!s) return 0;
        const int duplicate = fcntl(fd, F_DUPFD_CLOEXEC, 0);
        if (duplicate < 0) return 0;
        s->id = ++last_id_;
        s->kind = Kind::readiness;
        s->fd = duplicate;
        s->owner = owner;
        s->interests = interests;
        return s->id;
    }

    Id timer(std::int32_t milliseconds) {
        if (milliseconds < 0) { errno = EINVAL; return 0; }
        Slot* s = allocate();
        if (!s) return 0;
        std::int64_t now;
        if (!clock(now)) return 0;
        s->id = ++last_id_;
        s->kind = Kind::timer;
        s->deadline = now + std::int64_t(milliseconds)*1000000;
        return s->id;
    }

    bool claim(Id id) {
        Slot* s = find(id);
        if (!s || s->claimed) return false;
        s->claimed = true;
        return true;
    }

    bool cancel(Id id) {
        Slot* s = find(id);
        if (!s) return false;
        release(*s);
        return true;
    }

    bool has(Id id) { return find(id) != nullptr; }
    // Managed socket identities are distinct from raw fd registrations.
    // A close must wake a claimed waiter with a failure, even if the
    // descriptor number is subsequently reused for an unrelated socket.
    void invalidate_owner(Id owner) {
        if(owner<=0)return;
        for(auto& s:slots_) {
            if(!s.id || s.kind!=Kind::readiness || s.owner!=owner)continue;
            if(s.fd>=0)::close(s.fd);
            s.fd=-1;
            s.ready=true;
            s.flags=POLLNVAL;
        }
    }


    void close() {
        for (auto& s : slots_) if (s.id) release(s);
        closed_ = true;
    }

    Step step(bool idle, Event& event) {
        event = {};
        for (;;) {
            std::int64_t now;
            if (!clock(now)) return Step::error;
            expire(now);
            bool ready_claimed = false;
            for (auto& s : slots_) if (s.id && s.ready && s.claimed) ready_claimed = true;

            pollfd fds[Capacity];
            Slot* owners[Capacity];
            nfds_t count = 0;
            bool pending_claimed = false;
            int timeout = -1;
            for (auto& s : slots_) {
                if (!s.id || s.ready) continue;
                if (s.claimed) {
                    pending_claimed = true;
                    if (s.kind == Kind::timer) {
                        auto left = s.deadline - now;
                        int ms = left <= 0 ? 0 : int((left+999999)/1000000);
                        if (timeout < 0 || ms < timeout) timeout = ms;
                    }
                }
                if (s.kind == Kind::readiness) {
                    fds[count] = {s.fd, s.interests, 0};
                    owners[count++] = &s;
                }
            }
            // Never sleep with runnable actors or solely unclaimed waits.
            if (!idle || !pending_claimed || ready_claimed) timeout = 0;
            const int rc = ::poll(fds, count, timeout);
            if (rc < 0) {
                if (errno == EINTR) continue; // recompute monotonic deadline
                return Step::error;
            }
            for (nfds_t i = 0; i < count; ++i) {
                if (!fds[i].revents) continue;
                Slot& s = *owners[i];
                s.flags = fds[i].revents;
                s.ready = true;
                ::close(s.fd);
                s.fd = -1;
            }
            if (!clock(now)) return Step::error;
            expire(now);
            if (take(event)) return Step::delivered;
            if (!idle || !pending_claimed) return Step::empty;
            // An unclaimed source may have completed while waiting. Preserve
            // it, remove it from the poll set, and continue for claimed work.
        }
    }

private:
    struct Slot {
        Id id = 0;
        Kind kind = Kind::timer;
        int fd = -1;
        Id owner = 0;
        short interests = 0, flags = 0;
        bool claimed = false, ready = false;
        std::int64_t deadline = 0;
    };
    Slot slots_[Capacity]{};
    Id last_id_ = 0;
    bool closed_ = false;

    static bool clock(std::int64_t& now) {
        timespec t{};
        if (clock_gettime(CLOCK_MONOTONIC, &t) != 0) return false;
        now = std::int64_t(t.tv_sec)*1000000000 + t.tv_nsec;
        return true;
    }
    Slot* find(Id id) {
        if (id <= 0) return nullptr;
        for (auto& s : slots_) if (s.id == id) return &s;
        return nullptr;
    }
    Slot* allocate() {
        if (closed_) { errno = ECANCELED; return nullptr; }
        if (last_id_ == INT32_MAX) { errno = EOVERFLOW; return nullptr; }
        for (auto& s : slots_) if (!s.id) return &s;
        errno = ENOSPC; return nullptr;
    }
    static void release(Slot& s) {
        if (s.fd >= 0) ::close(s.fd);
        s = Slot{};
    }
    void expire(std::int64_t now) {
        for (auto& s : slots_)
            if (s.id && s.kind == Kind::timer && s.deadline <= now) s.ready = true;
    }
    bool take(Event& e) {
        Slot* next = nullptr;
        for (auto& s : slots_)
            if (s.id && s.ready && s.claimed && (!next || s.id < next->id)) next = &s;
        if (!next) return false;
        e = {next->id, next->kind, next->flags, bool(next->flags & POLLNVAL)};
        release(*next);
        return true;
    }
};
}
