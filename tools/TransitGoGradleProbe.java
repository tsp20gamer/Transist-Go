import java.net.*;
public class TransitGoGradleProbe {
 public static void main(String[] args)throws Exception{
  String configured=System.getenv("HTTPS_PROXY");if(configured==null)configured=System.getenv("https_proxy");
  if(configured==null){System.out.println("{\"skipped\":\"No configured HTTPS proxy\"}");return;}
  URI p=URI.create(configured);if(p.getUserInfo()!=null){System.out.println("{\"skipped\":\"Authenticated proxy not reused\"}");return;}
  Proxy proxy=new Proxy(Proxy.Type.HTTP,new InetSocketAddress(p.getHost(),p.getPort()));
  HttpURLConnection c=(HttpURLConnection)URI.create("https://services.gradle.org/distributions/gradle-9.4.1-bin.zip").toURL().openConnection(proxy);
  c.setRequestMethod("HEAD");c.setInstanceFollowRedirects(false);c.setConnectTimeout(10000);c.setReadTimeout(10000);
  int code=c.getResponseCode();String location=c.getHeaderField("Location");
  System.out.println("{\"transport\":\"Java using configured policy proxy\",\"method\":\"HEAD\",\"status\":"+code+",\"redirect_host\":\""+(location==null?"":URI.create(location).getHost())+"\",\"binary_downloaded\":false}");c.disconnect();
 }
}
