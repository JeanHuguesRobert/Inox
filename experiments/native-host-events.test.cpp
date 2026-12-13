// g++ -std=c++17 -Wall -Wextra -Werror -O2 experiments/native-host-events.test.cpp -o /tmp/inox-host-events
#include "../lib/native-tcp.hpp"
#include <cassert>
#include <cstdio>
#include <sys/socket.h>
#include <sys/time.h>
#include <signal.h>
using Adapter = inox_native::HostEvents<8>;
using Step = Adapter::Step;
using Kind = Adapter::Kind;
static volatile sig_atomic_t interrupted_count = 0;
static void tick(int) { interrupted_count = 1; }
static std::int64_t ns() {
    timespec t{};
    assert(clock_gettime(CLOCK_MONOTONIC,&t)==0);
    return std::int64_t(t.tv_sec)*1000000000+t.tv_nsec;
}
static void put(int fd) { assert(write(fd,"x",1)==1); }
static void get(int fd) { char c; assert(read(fd,&c,1)==1 && c=='x'); }

int main() {
    Adapter a;
    Adapter::Event e;
    int p[2], q[2];
    assert(pipe(p)==0 && pipe(q)==0);
    auto first = a.watch(p[0],POLLIN), second = a.watch(q[0],POLLIN);
    assert(first>0 && second>first && a.claim(first) && a.claim(second));
    assert(!a.claim(first));
    assert(a.step(false,e)==Step::empty && e.id==0);
    put(q[1]); put(p[1]);
    assert(a.step(true,e)==Step::delivered && e.id==first && (e.flags&POLLIN));
    get(p[0]);
    assert(a.step(false,e)==Step::delivered && e.id==second && (e.flags&POLLIN));
    get(q[0]);
    assert(!a.has(first) && !a.cancel(first) && a.step(true,e)==Step::empty);
    puts("PASS multiple descriptors, nonblocking and one-shot delivery");

    auto early=a.watch(p[0],POLLIN);
    put(p[1]);
    assert(a.step(false,e)==Step::empty && a.has(early));
    get(p[0]); // readiness already captured even before claim
    assert(a.claim(early) && a.step(true,e)==Step::delivered && e.id==early);
    puts("PASS early completion survives until claim");

    auto canceled=a.watch(q[0],POLLIN);
    assert(a.claim(canceled) && a.cancel(canceled));
    put(q[1]);
    assert(a.step(true,e)==Step::empty);
    auto fresh=a.watch(q[0],POLLIN);
    assert(fresh>canceled && a.claim(fresh) && a.step(true,e)==Step::delivered && e.id==fresh);
    get(q[0]);
    puts("PASS cancel and rearm use distinct identities");

    int s[2];
    assert(socketpair(AF_UNIX,SOCK_STREAM,0,s)==0);
    auto writable=a.watch(s[0],POLLOUT);
    assert(a.claim(writable) && a.step(false,e)==Step::delivered && (e.flags&POLLOUT));
    auto hungup=a.watch(s[0],POLLIN);
    assert(a.claim(hungup));
    close(s[1]);
    assert(a.step(true,e)==Step::delivered && e.id==hungup && (e.flags&POLLHUP));
    close(s[0]);
    puts("PASS socket writability and peer closure");

    // Descriptor number reuse does not change the watched open description.
    int old[2], replacement[2];
    assert(pipe(old)==0 && pipe(replacement)==0);
    int reused=old[0];
    auto original=a.watch(reused,POLLIN);
    assert(a.claim(original));
    close(reused);
    assert(dup2(replacement[0],reused)==reused);
    put(replacement[1]);
    assert(a.step(false,e)==Step::empty);
    put(old[1]);
    assert(a.step(true,e)==Step::delivered && e.id==original);
    close(reused); close(old[1]); close(replacement[0]); close(replacement[1]);
    puts("PASS descriptor reuse cannot redirect an existing registration");

    auto start=ns();
    auto later=a.timer(60), earlier=a.timer(15);
    assert(later>0 && earlier>later && a.claim(later) && a.claim(earlier));
    assert(a.step(true,e)==Step::delivered && e.id==earlier && e.kind==Kind::timer);
    assert(ns()-start>=15000000);
    assert(a.cancel(later));
    auto unclaimed=a.timer(100000);
    assert(a.step(true,e)==Step::empty && a.cancel(unclaimed));
    puts("PASS monotonic timers, nearest claimed deadline and quiescence");

    struct sigaction action{};
    action.sa_handler=tick;
    assert(sigemptyset(&action.sa_mask)==0 && sigaction(SIGALRM,&action,nullptr)==0);
    itimerval alarm{};
    alarm.it_value.tv_usec=1000;
    assert(setitimer(ITIMER_REAL,&alarm,nullptr)==0);
    auto interrupted=a.timer(20);
    assert(a.claim(interrupted));
    assert(a.step(true,e)==Step::delivered && e.id==interrupted);
    assert(interrupted_count==1);
    puts("PASS interrupted poll recomputes deadline");

    auto older=a.watch(p[0],POLLIN);
    auto immediate=a.timer(0);
    assert(a.claim(older) && a.claim(immediate));
    put(p[1]);
    assert(a.step(false,e)==Step::delivered && e.id==older);
    get(p[0]);
    assert(a.step(false,e)==Step::delivered && e.id==immediate);
    puts("PASS ready timers do not starve older descriptor events");

    assert(a.watch(-1,POLLIN)==0 && a.timer(-1)==0);
    for(int i=0;i<8;i++)assert(a.timer(0)>0);
    assert(a.timer(0)==0 && errno==ENOSPC);
    a.close();
    assert(a.timer(0)==0 && errno==ECANCELED);
    assert(a.step(true,e)==Step::empty);
    close(p[0]); close(p[1]); close(q[0]); close(q[1]);
    puts("PASS explicit capacity, invalid inputs and cleanup");
    // Managed socket handles and raw descriptor registrations cannot alias.
    inox_native::TcpSockets<4> tcp;
    Adapter events;
    auto listener=tcp.listen_local(0);
    assert(listener>0 && tcp.port(listener)>0);
    assert(tcp.accept(listener)==tcp.again);
    int client=socket(AF_INET,SOCK_STREAM|SOCK_CLOEXEC,0);
    assert(client>=0);
    sockaddr_in addr{};
    addr.sin_family=AF_INET;
    addr.sin_addr.s_addr=htonl(INADDR_LOOPBACK);
    addr.sin_port=htons(tcp.port(listener));
    assert(connect(client,reinterpret_cast<sockaddr*>(&addr),sizeof addr)==0);
    auto accepted=tcp.accept(listener);
    assert(accepted>0 && accepted!=listener);
    char buf[4097];
    assert(tcp.read_text(accepted,buf)==tcp.again);
    auto pending=tcp.watch(accepted,POLLIN,events);
    assert(pending>0 && events.claim(pending));
    assert(tcp.close(accepted,events));
    assert(events.step(true,e)==Step::delivered && e.id==pending && e.failed);
    assert(!tcp.close(accepted,events) && tcp.watch(accepted,POLLIN,events)==0);
    assert(tcp.read_text(accepted,buf)==tcp.error);
    assert(tcp.write_text(accepted,"stale")==tcp.error);
    close(client);
    assert(tcp.close(listener,events));
    auto newer=tcp.listen_local(0);
    assert(newer>accepted && tcp.close(newer,events));
    puts("PASS managed TCP handle lifecycle, would-block and close wakes waiter");

}
