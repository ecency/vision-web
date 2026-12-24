"""Runs nginx-multi-tenant.conf in a real nginx and asks it for addresses.

The file is mounted into the live container as it is and there is no staging, so a rule that
loads but does the wrong thing would reach every blog. The hosting API is a stub in the same
container: the post's permlink says what it answers.
"""

import http.client
import os
import shutil
import subprocess
import tempfile
import time
import unittest

CONF = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "nginx-multi-tenant.conf")
NAME = "nginx-conf-test-%d" % os.getpid()
# Not kept, or the second kind of host would be given what the first one asked for; "shared" is
# what the test of that cache uses.
STUB = """
map $arg_uri $store { default "no-store"; "~shared" ""; }
server {
    listen 3001;
    add_header Cache-Control $store always;
    location ~ ^/v1/meta/(?<asked>[^/]+)/home$ {
        if ($http_x_real_ip != "198.51.100.7") { return 403; }
        set $both "$asked $arg_uri";
        if ($arg_uri ~ "elsewhere") { return 403; }
        if ($both ~ "^hive-2 .*shared") { return 403; }
        if ($arg_uri ~ "broken") { return 500; }
        if ($arg_uri ~ "limited") { return 429; }
        if ($arg_uri ~ "odd") { return 431; }
        if ($arg_uri ~ "hangup") { return 444; }
        return 204;
    }
    location / { default_type text/html; return 200 "<title>$request_uri</title>"; }
}
"""
OWN, AWAY = "blog", "https://ecency.com"


def docker(*args):
    return subprocess.run(("docker",) + args, check=True, capture_output=True, text=True).stdout.strip()


# CI has docker; there a missing one must fail, not skip.
@unittest.skipUnless(shutil.which("docker") or os.environ.get("CI"), "needs docker")
class NginxConfTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.dir = tempfile.mkdtemp()
        cls.addClassCleanup(shutil.rmtree, cls.dir)
        os.chmod(cls.dir, 0o755)
        for name, text in (("stub.conf", STUB), ("index.html", '<!--# include virtual="/__tenant-meta" -->APP'),
                           ("alice.robots.txt", "robots of alice")):
            with open(os.path.join(cls.dir, name), "w") as f:
                f.write(text)
        docker("run", "-d", "--name", NAME, "--memory", "128m", "-p", "127.0.0.1::80",
               "--add-host", "hosting-api:127.0.0.1", "--add-host", "host.docker.internal:127.0.0.1",
               "-v", os.path.abspath(CONF) + ":/etc/nginx/conf.d/default.conf:ro",
               "-v", cls.dir + "/stub.conf:/etc/nginx/conf.d/stub.conf:ro",
               "-v", cls.dir + "/index.html:/usr/share/nginx/html/index.html:ro",
               "-v", cls.dir + ":/usr/share/nginx/html/configs:ro", "nginx:alpine")
        cls.addClassCleanup(subprocess.run, ("docker", "rm", "-f", NAME), capture_output=True)
        cls.port = int(docker("port", NAME, "80").splitlines()[0].rsplit(":", 1)[1])
        for _ in range(50):
            try:
                if cls.ask("alice", "/health")[0] == 200:
                    return
            except OSError:
                pass
            time.sleep(0.2)
        raise AssertionError(subprocess.run(("docker", "logs", NAME), capture_output=True, text=True).stderr)

    @classmethod
    def ask(cls, blog, path, custom=False):
        # The reader's address, as the proxy in front sets it.
        headers = {"Host": "blog.example" if custom else blog + ".blogs.ecency.com", "X-Real-IP": "198.51.100.7"}
        if custom and blog:
            headers["X-Tenant-Id"] = blog
        c = http.client.HTTPConnection("127.0.0.1", cls.port, timeout=15)
        try:
            c.request("GET", path, headers=headers)
            r = c.getresponse()
            return r.status, r.read().decode(), r.headers
        finally:
            c.close()

    def check(self, blog, cases):
        for custom in (False, True):
            for path, want in cases:
                with self.subTest(blog=blog, path=path, custom_domain=custom):
                    status, body, headers = self.ask(blog, path, custom)
                    if want == OWN:
                        head = "<title>/v1/meta/%s?uri=%s</title>" % (blog, path.split("?")[0])
                        self.assertEqual((status, body), (200, head + "APP"))
                        self.assertEqual(headers["Cache-Control"], "no-cache")
                    else:
                        self.assertEqual((status, headers["Location"]), (301, want))
                        # A browser keeps a 301 without this for good.
                        self.assertEqual(headers["Cache-Control"], "max-age=3600")

    def test_personal_blog_answers_for_its_owner(self):
        self.check("alice", [(p, OWN) for p in (
            "/", "/?preview=1", "/blog", "/blog?q=@bob/post", "/search", "/about", "/publish", "/login",
            "/@alice/my-post", "/@alice/my-post?a=1", "/%40alice/my-post", "/@Alice/my-post",
            "/travel/@alice/my-post", "/hive-125125/@alice/my-post/", "/@alice/elsewhere",
            "/edit/@alice/my-post", "/edit/@bob/post",
            # The same addresses, spelled differently.
            "/@%61lice/my-post", "/foo_bar/@alice/my-post", "//@alice//my-post")])

    def test_personal_blog_sends_everything_else_to_ecency(self):
        self.check("alice", [
            ("/@bob/post", AWAY + "/@bob/post"),
            ("/@bob/post?a=1&b=2", AWAY + "/@bob/post"),
            # In the form ecency.com serves, so the reader is redirected once.
            ("/travel/@bob/post", AWAY + "/@bob/post"),
            ("/%40bob/post", AWAY + "/@bob/post"),
            ("/@bob/post/", AWAY + "/@bob/post"),
            ("/foo_bar/@bob/post", AWAY + "/@bob/post"),
            ("/f%6Fo/@bob/post", AWAY + "/@bob/post"),
            ("//@bob/post", AWAY + "/@bob/post"),
            ("/travel//@bob/post", AWAY + "/@bob/post"),
            ("/travel%2F@bob/post", AWAY + "/travel%2F@bob/post"),
            # The app reads the owner's name as the category here.
            ("/@alice/@bob/post", AWAY + "/@bob/post"),
            ("/@bob", AWAY + "/@bob"),
            ("/@bob/", AWAY + "/@bob"),
            # Another author, whatever the name starts with.
            ("/@alice.bob/post", AWAY + "/@alice.bob/post"),
            ("/@alice2/post", AWAY + "/@alice2/post"),
            ("/@alic/post", AWAY + "/@alic/post"),
            ("/@bob/alice", AWAY + "/@bob/alice"),
            # The app has no profile page, not for the owner either.
            ("/@alice", AWAY + "/@alice"),
            ("/@bob/x%0d%0aSet-Cookie:a=b", AWAY + "/@bob/x%0d%0aSet-Cookie:a=b"),
        ])

    def test_dot_in_a_blog_name_is_a_dot(self):
        self.check("a.lice", [("/@a.lice/p", OWN), ("/@axlice/p", AWAY + "/@axlice/p")])

    def test_community_blog_asks_where_a_post_belongs(self):
        self.check("hive-125125", [
            ("/", OWN),
            ("/@bob/post", OWN),
            ("/hive-125125/@bob/post", OWN),
            ("/%40bob/post", OWN),
            ("/@hive-125125/post", OWN),
            ("/edit/@bob/elsewhere", OWN),
            ("/Edit/@bob/elsewhere", OWN),
            ("/HIVE-125125/@Bob/elsewhere", AWAY + "/@Bob/elsewhere"),
            ("/@hive-125125/elsewhere", AWAY + "/@hive-125125/elsewhere"),
            ("/@bob/elsewhere", AWAY + "/@bob/elsewhere"),
            ("/%40bob/elsewhere", AWAY + "/@bob/elsewhere"),
            ("/hive-125125/@bob/elsewhere/", AWAY + "/@bob/elsewhere"),
            ("/foo_bar/@bob/post", OWN),
            ("/foo_bar/@bob/elsewhere", AWAY + "/@bob/elsewhere"),
            ("//@bob/elsewhere", AWAY + "/@bob/elsewhere"),
            ("/@bob", AWAY + "/@bob"),
            ("/@hive-125125", AWAY + "/@hive-125125"),
        ])

    def test_answers_are_kept_per_community(self):
        self.check("hive-1", [("/@bob/shared", OWN)])
        self.check("hive-2", [("/@bob/shared", AWAY + "/@bob/shared")])

    def test_community_blog_answers_when_the_api_does_not(self):
        self.check("hive-125125", [("/@bob/" + p, OWN) for p in ("broken", "limited", "odd", "hangup")])

    def test_domain_without_a_blog_redirects_nothing(self):
        status, _, _ = self.ask("", "/@bob/post", custom=True)
        self.assertEqual(status, 200)

    def test_files_are_answered_as_before(self):
        self.assertEqual(self.ask("alice", "/static/missing.js")[0], 404)
        status, body, headers = self.ask("alice", "/robots.txt")
        self.assertEqual((status, body, headers["Cache-Control"]), (200, "robots of alice", None))


if __name__ == "__main__":
    unittest.main()
